"""
backend/pdf_signer.py
Digital Signature & PDF Verification Module for SecureReport (Tugas 3).
Produces ISO 32000-1 / RFC 5652 compliant PDF digital signatures:
- On-the-fly Self-Signed X.509 certificate generated from the user's RSA-2048 keypair
- Detached CMS / PKCS#7 SignedData (/SubFilter /adbe.pkcs7.detached) via cryptography
- Valid PDF Incremental Update (/AcroForm, /FT /Sig, /Annots, xref/XRef Stream) via pypdf
- Strict ByteRange verification (outside '<' and '>', b1 + len1 == len(pdf_bytes))
  with dual-mode verification (PKCS#7 standard + legacy raw-RSA fallback).
"""

import hashlib
import hmac
import io
import re
import unicodedata
from datetime import datetime, timedelta, timezone

from cryptography import x509
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.serialization import pkcs7
from cryptography.x509.oid import NameOID
from pypdf import PdfReader, PdfWriter
from pypdf.generic import (
    ArrayObject,
    ByteStringObject,
    DictionaryObject,
    IndirectObject,
    NameObject,
    NumberObject,
    TextStringObject,
)

# 4096 bytes = 8192 hex chars (comfortably fits RSA-2048/4096 PKCS#7 DER + X.509 cert)
_PKCS7_PLACEHOLDER_BYTES = 4096
# Fixed-width ByteRange sentinel numbers so in-place patching never shifts xref offsets
_BR_PLACEHOLDER_VALS = (0, 1111111111, 2222222222, 3333333333)
# OID 1.2.840.113549.1.9.4 (messageDigest) DER value bytes
_OID_MESSAGE_DIGEST = b"\x2a\x86\x48\x86\xf7\x0d\x01\x09\x04"


def _sanitize_pdf_text(value: str, max_len: int = 240) -> str:
    """Normalizes metadata text into safe printable Latin-1 without control characters."""
    text = unicodedata.normalize("NFKC", str(value or ""))
    text = "".join(ch if ord(ch) >= 32 and ord(ch) != 127 else " " for ch in text).strip()
    text = text[:max_len]
    return text.encode("latin1", errors="replace").decode("latin1")


def _extract_pdf_literal(pdf_bytes: bytes, tag: bytes, start_pos: int) -> str:
    """Extracts and unescapes a PDF string literal (including octal \\ddd escapes)."""
    idx = pdf_bytes.find(tag, start_pos)
    if idx == -1:
        return ""
    pos = idx + len(tag)
    n = len(pdf_bytes)
    out = bytearray()
    while pos < n:
        b = pdf_bytes[pos]
        if b == 0x5C:  # backslash '\'
            pos += 1
            if pos >= n:
                break
            nxt = pdf_bytes[pos]
            # Octal escape \ddd (1-3 octal digits)
            if 0x30 <= nxt <= 0x37:
                oct_digits = bytes([nxt])
                for _ in range(2):
                    if pos + 1 < n and 0x30 <= pdf_bytes[pos + 1] <= 0x37:
                        pos += 1
                        oct_digits += bytes([pdf_bytes[pos]])
                    else:
                        break
                out.append(int(oct_digits, 8) & 0xFF)
            elif nxt == ord("n"):
                out.append(0x0A)
            elif nxt == ord("r"):
                out.append(0x0D)
            elif nxt == ord("t"):
                out.append(0x09)
            else:
                out.append(nxt)
        elif b == 0x29:  # unescaped closing ')'
            break
        else:
            out.append(b)
        pos += 1
    if out.startswith(b"\xfe\xff"):
        return out[2:].decode("utf-16-be", errors="ignore")
    return out.decode("latin1", errors="ignore")


def _build_self_signed_cert(private_key, signer_name: str) -> x509.Certificate:
    """Builds a standards-compliant Self-Signed X.509 v3 certificate from the user's RSA key."""
    now = datetime.now(timezone.utc)
    cn = _sanitize_pdf_text(signer_name, max_len=64) or "SecureReport Signer"
    subject = issuer = x509.Name(
        [
            x509.NameAttribute(NameOID.COMMON_NAME, cn),
            x509.NameAttribute(NameOID.ORGANIZATION_NAME, "SecureReport System"),
            x509.NameAttribute(NameOID.COUNTRY_NAME, "ID"),
        ]
    )
    return (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(private_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=5))
        .not_valid_after(now + timedelta(days=365))
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(
            x509.KeyUsage(
                digital_signature=True,
                content_commitment=True,
                key_encipherment=False,
                data_encipherment=False,
                key_agreement=False,
                key_cert_sign=False,
                crl_sign=False,
                encipher_only=False,
                decipher_only=False,
            ),
            critical=True,
        )
        .sign(private_key=private_key, algorithm=hashes.SHA256())
    )


def _prepare_incremental_writer(pdf_bytes: bytes) -> PdfWriter:
    """
    Opens `pdf_bytes` with pypdf PdfWriter(incremental=True).
    If a minimal/toy PDF lacks a valid xref/startxref table, normalizes it cleanly first
    so the resulting signed PDF always has a valid ISO 32000-1 xref table.
    """
    try:
        return PdfWriter(io.BytesIO(pdf_bytes), incremental=True)
    except Exception:
        reader = PdfReader(io.BytesIO(pdf_bytes), strict=False)
        norm = PdfWriter()
        norm.append(reader)
        norm_buf = io.BytesIO()
        norm.write(norm_buf)
        return PdfWriter(io.BytesIO(norm_buf.getvalue()), incremental=True)


def sign_pdf_document(
    pdf_bytes: bytes,
    private_key_pem: str,
    signer_name: str = "SecureReport Signer",
    reason: str = "Evidence & Document Authenticity Verification",
    location: str = "SecureReport System",
) -> bytes:
    """
    Signs a PDF document digitally using an ISO 32000-1 incremental update,
    Self-Signed X.509 certificate, and RFC 5652 detached PKCS#7 / CMS SignedData
    (/SubFilter /adbe.pkcs7.detached) verifiable by Adobe Acrobat Reader, Foxit,
    and SecureReport's verifier.
    """
    if not pdf_bytes.startswith(b"%PDF-"):
        raise ValueError("Invalid PDF data: missing %PDF- header.")

    private_key = serialization.load_pem_private_key(
        private_key_pem.encode("utf-8") if isinstance(private_key_pem, str) else private_key_pem,
        password=None,
    )

    cert = _build_self_signed_cert(private_key, signer_name)

    now_utc = datetime.now(timezone.utc)
    timestamp_str = now_utc.strftime("D:%Y%m%d%H%M%SZ")
    safe_reason = _sanitize_pdf_text(reason, max_len=200)
    safe_signer_name = _sanitize_pdf_text(signer_name, max_len=120)
    safe_location = _sanitize_pdf_text(location, max_len=120)

    writer = _prepare_incremental_writer(pdf_bytes)

    # Unique signature field name (supports multiple incremental signatures cleanly)
    existing_sig_count = 0
    root = writer.root_object
    if "/AcroForm" in root:
        acro_obj = root["/AcroForm"].get_object()
        if "/Fields" in acro_obj:
            existing_sig_count = len(acro_obj["/Fields"].get_object())
    sig_field_name = f"SecureReportSig_{existing_sig_count + 1}_{int(now_utc.timestamp())}"

    sig_dict = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Sig"),
            NameObject("/Filter"): NameObject("/Adobe.PPKLite"),
            NameObject("/SubFilter"): NameObject("/adbe.pkcs7.detached"),
            NameObject("/ByteRange"): ArrayObject([NumberObject(v) for v in _BR_PLACEHOLDER_VALS]),
            NameObject("/Contents"): ByteStringObject(b"\x00" * _PKCS7_PLACEHOLDER_BYTES),
            NameObject("/Reason"): TextStringObject(safe_reason),
            NameObject("/Name"): TextStringObject(safe_signer_name),
            NameObject("/Location"): TextStringObject(safe_location),
            NameObject("/M"): TextStringObject(timestamp_str),
        }
    )
    sig_ref = writer._add_object(sig_dict)

    field_dict = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Annot"),
            NameObject("/Subtype"): NameObject("/Widget"),
            NameObject("/FT"): NameObject("/Sig"),
            NameObject("/T"): TextStringObject(sig_field_name),
            NameObject("/F"): NumberObject(132),  # Print (4) + Locked (128)
            NameObject("/Rect"): ArrayObject(
                [NumberObject(0), NumberObject(0), NumberObject(0), NumberObject(0)]
            ),
            NameObject("/V"): sig_ref,
        }
    )

    if len(writer.pages) > 0:
        page0 = writer.pages[0]
        if page0.indirect_reference is not None:
            field_dict[NameObject("/P")] = page0.indirect_reference

    field_ref = writer._add_object(field_dict)

    # Link signature widget to first page /Annots
    if len(writer.pages) > 0:
        page0 = writer.pages[0]
        if "/Annots" not in page0:
            page0[NameObject("/Annots")] = ArrayObject()
        annots_entry = page0["/Annots"]
        annots = annots_entry.get_object()
        annots.append(field_ref)
        if isinstance(annots_entry, IndirectObject):
            writer._replace_object(annots_entry, annots)
        if page0.indirect_reference is not None:
            writer._replace_object(page0.indirect_reference, page0)

    # Link signature field to /Catalog -> /AcroForm -> /Fields & /SigFlags 3
    if "/AcroForm" not in root:
        root[NameObject("/AcroForm")] = DictionaryObject(
            {
                NameObject("/Fields"): ArrayObject(),
                NameObject("/SigFlags"): NumberObject(3),
            }
        )
    acro_entry = root["/AcroForm"]
    acro = acro_entry.get_object()
    acro[NameObject("/SigFlags")] = NumberObject(3)
    if "/Fields" not in acro:
        acro[NameObject("/Fields")] = ArrayObject()
    fields_entry = acro["/Fields"]
    fields = fields_entry.get_object()
    fields.append(field_ref)
    if isinstance(fields_entry, IndirectObject):
        writer._replace_object(fields_entry, fields)
    if isinstance(acro_entry, IndirectObject):
        writer._replace_object(acro_entry, acro)
    if root.indirect_reference is not None:
        writer._replace_object(root.indirect_reference, root)

    staged_buf = io.BytesIO()
    writer.write(staged_buf)
    staged = bytearray(staged_buf.getvalue())

    # Locate the placeholder /ByteRange and /Contents in the appended incremental section
    br_pattern = re.compile(
        rb"/ByteRange\s*\[\s*0\s+1111111111\s+2222222222\s+3333333333\s*\]"
    )
    br_matches = list(br_pattern.finditer(staged))
    if not br_matches:
        raise RuntimeError("Failed to locate signature /ByteRange placeholder in incremental PDF.")
    br_match = br_matches[-1]
    br_start, br_end = br_match.span()

    contents_needle = b"/Contents <" + (b"0" * (_PKCS7_PLACEHOLDER_BYTES * 2)) + b">"
    contents_pos = staged.find(contents_needle, br_end)
    if contents_pos == -1:
        raise RuntimeError("Failed to locate signature /Contents placeholder in incremental PDF.")

    lt_pos = contents_pos + len(b"/Contents ")  # index of '<'
    hex_start = lt_pos + 1
    hex_len = _PKCS7_PLACEHOLDER_BYTES * 2
    gt_pos = hex_start + hex_len  # index of '>'

    # ISO 32000-1 ByteRange: excludes '<' and '>' of /Contents <...>
    b0 = 0
    len0 = lt_pos
    b1 = gt_pos + 1
    len1 = len(staged) - b1

    br_replacement = f"/ByteRange [ {b0} {len0} {b1} {len1}".encode("ascii")
    placeholder_span_len = br_end - br_start
    if len(br_replacement) + 1 > placeholder_span_len:
        raise RuntimeError("ByteRange replacement exceeds reserved placeholder width.")
    br_replacement = br_replacement.ljust(placeholder_span_len - 1, b" ") + b"]"
    staged[br_start:br_end] = br_replacement

    # Compute detached PKCS#7 / CMS SignedData over exact ByteRange bytes (no double-hashing)
    signed_payload = bytes(staged[b0 : b0 + len0]) + bytes(staged[b1 : b1 + len1])
    pkcs7_der = (
        pkcs7.PKCS7SignatureBuilder()
        .set_data(signed_payload)
        .add_signer(cert, private_key, hashes.SHA256())
        .sign(
            serialization.Encoding.DER,
            [pkcs7.PKCS7Options.DetachedSignature, pkcs7.PKCS7Options.Binary],
        )
    )

    sig_hex = pkcs7_der.hex().encode("ascii")
    if len(sig_hex) > hex_len:
        raise RuntimeError(
            f"PKCS#7 signature ({len(sig_hex)} hex chars) exceeds placeholder ({hex_len})."
        )
    staged[hex_start : hex_start + hex_len] = sig_hex.ljust(hex_len, b"0")

    return bytes(staged)


# ---------------------------------------------------------------------------
# Minimal RFC 5652 ASN.1 DER parser for PKCS#7 Detached SignedData verification
# ---------------------------------------------------------------------------
def _der_read_tlv(buf: bytes, offset: int) -> tuple[int, int, int, int]:
    """
    Reads one ASN.1 DER TLV at `offset`.
    Returns (tag, value_start, value_end, next_offset).
    """
    if offset >= len(buf):
        raise ValueError("Truncated DER element")
    tag = buf[offset]
    pos = offset + 1
    if pos >= len(buf):
        raise ValueError("Truncated DER length")
    first_len = buf[pos]
    pos += 1
    if first_len < 0x80:
        length = first_len
    else:
        num_bytes = first_len & 0x7F
        if num_bytes == 0 or pos + num_bytes > len(buf):
            raise ValueError("Invalid DER length encoding")
        length = int.from_bytes(buf[pos : pos + num_bytes], "big")
        pos += num_bytes
    end = pos + length
    if end > len(buf):
        raise ValueError("DER element extends past buffer")
    return tag, pos, end, end


def _der_iter_children(buf: bytes, start: int, end: int) -> list[tuple[int, int, int, int]]:
    items = []
    pos = start
    while pos < end:
        tlv = _der_read_tlv(buf, pos)
        items.append(tlv)
        pos = tlv[3]
    return items


def _extract_der_exact(padded_bytes: bytes) -> bytes | None:
    """Returns the exact top-level DER SEQUENCE slice (stripping trailing zero padding safely)."""
    if not padded_bytes or padded_bytes[0] != 0x30:
        return None
    try:
        _, _, _, end = _der_read_tlv(padded_bytes, 0)
        return padded_bytes[:end]
    except Exception:
        return None


def _verify_pkcs7_detached(
    der_bytes: bytes,
    signed_data_bytes: bytes,
    public_key,
) -> tuple[bool, bool, str]:
    """
    Cryptographically verifies a detached RFC 5652 PKCS#7 SignedData blob against
    `signed_data_bytes` and `public_key`.
    Returns (integrity_intact, signature_valid, certificate_subject_cn).
    """
    # 1. Verify embedded X.509 certificate matches expected public key
    cert_cn = ""
    certs = pkcs7.load_der_pkcs7_certificates(der_bytes)
    if not certs:
        return False, False, ""

    expected_pub_der = public_key.public_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    matched_cert = None
    for c in certs:
        cert_pub_der = c.public_key().public_bytes(
            encoding=serialization.Encoding.DER,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        )
        if hmac.compare_digest(cert_pub_der, expected_pub_der):
            matched_cert = c
            cn_attrs = c.subject.get_attributes_for_oid(NameOID.COMMON_NAME)
            cert_cn = cn_attrs[0].value if cn_attrs else ""
            break
    if matched_cert is None:
        # Certificate belongs to a different key; still check document digest for accurate reporting
        cert_key_matches = False
    else:
        cert_key_matches = True

    # 2. Parse ContentInfo -> [0] SignedData -> signerInfos -> SignerInfo
    tag, ci_s, ci_e, _ = _der_read_tlv(der_bytes, 0)
    if tag != 0x30:
        raise ValueError("ContentInfo is not a SEQUENCE")
    ci_children = _der_iter_children(der_bytes, ci_s, ci_e)
    signed_data_wrapper = next((c for c in ci_children if c[0] == 0xA0), None)
    if not signed_data_wrapper:
        raise ValueError("Missing SignedData [0] wrapper")

    sd_tag, sd_s, sd_e, _ = _der_read_tlv(der_bytes, signed_data_wrapper[1])
    if sd_tag != 0x30:
        raise ValueError("SignedData is not a SEQUENCE")
    sd_children = _der_iter_children(der_bytes, sd_s, sd_e)
    # signerInfos is the last SET (0x31) in SignedData
    signer_infos_set = next((c for c in reversed(sd_children) if c[0] == 0x31), None)
    if not signer_infos_set:
        raise ValueError("Missing signerInfos SET")

    si_list = _der_iter_children(der_bytes, signer_infos_set[1], signer_infos_set[2])
    if not si_list:
        raise ValueError("Empty signerInfos")
    si_tag, si_s, si_e, _ = si_list[0]
    if si_tag != 0x30:
        raise ValueError("SignerInfo is not a SEQUENCE")
    si_children = _der_iter_children(der_bytes, si_s, si_e)

    # Locate optional signedAttrs [0] (0xA0) and signature OCTET STRING (0x04)
    signed_attrs_tlv = next((c for c in si_children if c[0] == 0xA0), None)
    sig_octet_tlv = next((c for c in si_children if c[0] == 0x04), None)
    if not sig_octet_tlv:
        raise ValueError("Missing signature OCTET STRING in SignerInfo")
    rsa_sig_bytes = der_bytes[sig_octet_tlv[1] : sig_octet_tlv[2]]

    computed_digest = hashlib.sha256(signed_data_bytes).digest()

    if signed_attrs_tlv is not None:
        # Find messageDigest attribute inside signedAttrs
        embedded_digest = None
        for attr_tag, attr_s, attr_e, _ in _der_iter_children(
            der_bytes, signed_attrs_tlv[1], signed_attrs_tlv[2]
        ):
            if attr_tag != 0x30:
                continue
            attr_parts = _der_iter_children(der_bytes, attr_s, attr_e)
            if len(attr_parts) >= 2 and attr_parts[0][0] == 0x06:
                oid_bytes = der_bytes[attr_parts[0][1] : attr_parts[0][2]]
                if oid_bytes == _OID_MESSAGE_DIGEST and attr_parts[1][0] == 0x31:
                    val_items = _der_iter_children(der_bytes, attr_parts[1][1], attr_parts[1][2])
                    if val_items and val_items[0][0] == 0x04:
                        embedded_digest = der_bytes[val_items[0][1] : val_items[0][2]]
                        break

        if embedded_digest is None:
            return False, False, cert_cn

        integrity_intact = hmac.compare_digest(embedded_digest, computed_digest)
        if not integrity_intact or not cert_key_matches:
            return integrity_intact, False, cert_cn

        # RFC 5652 §5.4: Re-tag implicit [0] (0xA0) to EXPLICIT SET (0x31) before verifying signature
        attrs_raw_start = signed_attrs_tlv[1] - (
            signed_attrs_tlv[1] - (signed_attrs_tlv[1] - 1)
        )
        # Reconstruct exact TLV header with tag 0x31 + original length & value bytes
        # Find exact start offset of signedAttrs TLV
        sa_idx = si_children.index(signed_attrs_tlv)
        sa_tlv_start = si_s if sa_idx == 0 else si_children[sa_idx - 1][3]
        set_encoded_attrs = b"\x31" + der_bytes[sa_tlv_start + 1 : signed_attrs_tlv[3]]

        try:
            public_key.verify(
                rsa_sig_bytes,
                set_encoded_attrs,
                padding.PKCS1v15(),
                hashes.SHA256(),
            )
            return True, True, cert_cn
        except InvalidSignature:
            return True, False, cert_cn
    else:
        if not cert_key_matches:
            return False, False, cert_cn
        try:
            public_key.verify(
                rsa_sig_bytes,
                signed_data_bytes,
                padding.PKCS1v15(),
                hashes.SHA256(),
            )
            return True, True, cert_cn
        except InvalidSignature:
            return False, False, cert_cn


def _locate_latest_signature_span(pdf_bytes: bytes) -> dict | None:
    """Locates the latest /ByteRange and /Contents <...> block in `pdf_bytes`."""
    br_matches = list(re.finditer(rb"/ByteRange\s*\[([^\]]+)\]", pdf_bytes))
    if not br_matches:
        return None
    m = br_matches[-1]
    br_str = m.group(0).decode("ascii", errors="ignore")
    try:
        parts = [int(n) for n in m.group(1).split()]
        if len(parts) != 4:
            return None
    except ValueError:
        return None

    contents_match = re.search(rb"/Contents\s*<([0-9A-Fa-f\s]*)>", pdf_bytes[m.end() :])
    if not contents_match:
        return None

    lt_pos = m.end() + contents_match.start(1) - 1  # index of '<'
    hex_start = m.end() + contents_match.start(1)
    hex_end = m.end() + contents_match.end(1)
    gt_pos = hex_end  # index of '>'

    return {
        "br_str": br_str,
        "parts": tuple(parts),
        "lt_pos": lt_pos,
        "hex_start": hex_start,
        "hex_end": hex_end,
        "gt_pos": gt_pos,
        "sig_hex": contents_match.group(1),
    }


def verify_pdf_signature(pdf_bytes: bytes, public_key_pem: str) -> dict:
    """
    Verifies the digital signature and document integrity of a signed PDF.
    Supports both ISO 32000-1 PKCS#7 Detached signatures (new standard) and
    legacy raw-RSA signatures for backwards compatibility.
    """
    try:
        public_key = serialization.load_pem_public_key(
            public_key_pem.encode("utf-8") if isinstance(public_key_pem, str) else public_key_pem
        )
    except Exception as e:
        return {
            "is_valid": False,
            "integrity_intact": False,
            "signature_valid": False,
            "signer_name": "Unknown",
            "signing_time": "",
            "reason": "",
            "message": f"Failed to load public key: {str(e)}",
        }

    span = _locate_latest_signature_span(pdf_bytes)
    if not span:
        return {
            "is_valid": False,
            "integrity_intact": False,
            "signature_valid": False,
            "signer_name": "Unknown",
            "signing_time": "",
            "reason": "",
            "message": "No valid digital signature (/ByteRange & /Contents) found in PDF.",
        }

    b0, len0, b1, len1 = span["parts"]
    br_str = span["br_str"]
    lt_pos = span["lt_pos"]
    hex_start = span["hex_start"]
    hex_end = span["hex_end"]
    gt_pos = span["gt_pos"]

    try:
        full_sig_bytes = bytes.fromhex(b"".join(span["sig_hex"].split()).decode("ascii"))
    except Exception as e:
        return {
            "is_valid": False,
            "integrity_intact": False,
            "signature_valid": False,
            "signer_name": "Unknown",
            "signing_time": "",
            "reason": "",
            "message": f"Failed to decode signature hex: {str(e)}",
        }

    meta = extract_pdf_signature_metadata(pdf_bytes)
    signer_name = meta.get("signer_name") or "Unknown"
    reason = meta.get("reason") or "N/A"
    signing_time = meta.get("signing_time") or "N/A"

    # Strict EOF coverage check (prevents post-signing incremental tampering / appended bytes)
    iso_bounds_ok = b0 == 0 and len0 == lt_pos and b1 == gt_pos + 1 and b1 + len1 == len(pdf_bytes)
    legacy_bounds_ok = (
        b0 == 0 and len0 == hex_start and b1 == hex_end and b1 + len1 == len(pdf_bytes)
    )

    if not (iso_bounds_ok or legacy_bounds_ok) or len0 + len1 > len(pdf_bytes):
        return {
            "is_valid": False,
            "integrity_intact": False,
            "signature_valid": False,
            "signer_name": signer_name,
            "signing_time": signing_time,
            "reason": reason,
            "byte_range": br_str,
            "message": "ByteRange bounds mismatch or trailing modification detected (document tampered or corrupted).",
        }

    signed_payload = pdf_bytes[b0 : b0 + len0] + pdf_bytes[b1 : b1 + len1]

    # Mode 1: Standard RFC 5652 PKCS#7 Detached SignedData
    der_exact = _extract_der_exact(full_sig_bytes)
    if der_exact is not None and iso_bounds_ok:
        try:
            integrity_intact, signature_valid, cert_cn = _verify_pkcs7_detached(
                der_exact, signed_payload, public_key
            )
            is_valid = integrity_intact and signature_valid
            message = (
                "Signature is valid (PKCS#7 / ISO 32000-1) and document integrity is intact."
                if is_valid
                else (
                    "Document integrity was compromised (hash mismatch after signing)."
                    if not integrity_intact
                    else "Signature cryptographic check failed (signer key does not match)."
                )
            )
            return {
                "is_valid": is_valid,
                "integrity_intact": integrity_intact,
                "signature_valid": signature_valid,
                "signer_name": signer_name if signer_name != "Unknown" else (cert_cn or "Unknown"),
                "signing_time": signing_time,
                "reason": reason,
                "byte_range": br_str,
                "signature_format": "pkcs7-detached",
                "message": message,
            }
        except Exception:
            return {
                "is_valid": False,
                "integrity_intact": False,
                "signature_valid": False,
                "signer_name": signer_name,
                "signing_time": signing_time,
                "reason": reason,
                "byte_range": br_str,
                "signature_format": "pkcs7-detached",
                "message": "PKCS#7 signature structure is corrupted or invalid.",
            }

    # Mode 2: Legacy raw-RSA fallback (for PDFs signed before PKCS#7 upgrade)
    document_hash = hashlib.sha256(signed_payload).digest()
    signature_to_verify = full_sig_bytes[:256]
    signature_valid = False
    try:
        public_key.verify(
            signature_to_verify,
            document_hash,
            padding.PKCS1v15(),
            hashes.SHA256(),
        )
        signature_valid = True
    except InvalidSignature:
        try:
            trimmed_sig = full_sig_bytes.rstrip(b"\x00")
            public_key.verify(
                trimmed_sig,
                document_hash,
                padding.PKCS1v15(),
                hashes.SHA256(),
            )
            signature_valid = True
        except Exception:
            signature_valid = False
    except Exception:
        signature_valid = False

    return {
        "is_valid": signature_valid,
        "integrity_intact": signature_valid,
        "signature_valid": signature_valid,
        "signer_name": signer_name,
        "signing_time": signing_time,
        "reason": reason,
        "byte_range": br_str,
        "signature_format": "legacy-raw-rsa",
        "message": (
            "Signature is valid and document integrity is intact."
            if signature_valid
            else "Signature verification failed or document was modified."
        ),
    }


def extract_pdf_signature_metadata(pdf_bytes: bytes) -> dict:
    """Extracts the latest embedded signature metadata (/ByteRange, /Name, /Reason, /Location, /M, raw bytes)."""
    span = _locate_latest_signature_span(pdf_bytes)
    if not span:
        return {"has_signature": False}

    hex_end = span["hex_end"]
    try:
        full_bytes = bytes.fromhex(b"".join(span["sig_hex"].split()).decode("ascii"))
        der_exact = _extract_der_exact(full_bytes)
        sig_bytes = der_exact if der_exact is not None else full_bytes[:256]
    except Exception:
        sig_bytes = b""

    signer_name = _extract_pdf_literal(pdf_bytes, b"/Name (", hex_end)
    reason = _extract_pdf_literal(pdf_bytes, b"/Reason (", hex_end)
    location = _extract_pdf_literal(pdf_bytes, b"/Location (", hex_end)
    signing_time = _extract_pdf_literal(pdf_bytes, b"/M (", hex_end)

    # Also inspect via pypdf if any field was stored in another order or UTF-16BE
    if not signer_name or not reason:
        try:
            reader = PdfReader(io.BytesIO(pdf_bytes), strict=False)
            acro = reader.trailer["/Root"].get("/AcroForm")
            if acro:
                fields = acro.get_object().get("/Fields") or []
                for fref in reversed(fields):
                    fobj = fref.get_object()
                    v = fobj.get("/V")
                    if v:
                        vobj = v.get_object()
                        if not signer_name and "/Name" in vobj:
                            signer_name = str(vobj["/Name"])
                        if not reason and "/Reason" in vobj:
                            reason = str(vobj["/Reason"])
                        if not location and "/Location" in vobj:
                            location = str(vobj["/Location"])
                        if not signing_time and "/M" in vobj:
                            signing_time = str(vobj["/M"])
                        break
        except Exception:
            pass

    return {
        "has_signature": True,
        "byte_range": span["br_str"],
        "signer_name": signer_name,
        "reason": reason,
        "location": location,
        "signing_time": signing_time,
        "signature_bytes": sig_bytes,
    }
