"""
frontend/views/sharing.py
Antarmuka Tugas 2: berbagi data privat antar pengguna dengan Envelope Encryption
dan pengiriman kunci out-of-band (RSA-2048, OAEP SHA-256).

Tiga bagian yang dipakai oleh portal pelapor:
- render_request_access_tab   : jelajah laporan pengguna lain dan minta akses
- render_incoming_requests_tab: pemilik laporan menyetujui, menolak, atau mencabut
- render_outgoing_requests_tab: peminta menempelkan token dan membuka laporan
"""

import html
from urllib.parse import quote

import streamlit as st
import sharing_service

from components.icons import (
    icon,
    ICON_SHIELD_CHECK,
    ICON_LOCK,
    ICON_UNLOCK,
    ICON_KEY,
    ICON_USER,
    ICON_FILE_TEXT,
    ICON_CHECK_CIRCLE,
    ICON_ALERT_TRIANGLE,
    ICON_SEND,
    ICON_INBOX,
    ICON_CLOCK,
    ICON_X_CIRCLE,
    ICON_SEARCH,
)
from components.layout import callout
from components.utils import clean_html
from components.previewers import (
    render_ktp_preview,
    render_pdf_preview,
    render_video_preview,
)
from components.tracking_db import get_report_disposition


# ---------------------------------------------------------------------------
# Helper kecil
# ---------------------------------------------------------------------------

STATUS_STYLE = {
    "pending": {"label": "Menunggu persetujuan", "bg": "#fffbeb", "color": "#b45309", "border": "#fde68a", "icon": ICON_CLOCK},
    "approved": {"label": "Disetujui", "bg": "#ecfdf5", "color": "#059669", "border": "#a7f3d0", "icon": ICON_CHECK_CIRCLE},
    "rejected": {"label": "Ditolak atau dicabut", "bg": "#fef2f2", "color": "#b91c1c", "border": "#fecaca", "icon": ICON_X_CIRCLE},
}


def _status_badge(status: str) -> str:
    s = STATUS_STYLE.get(status, STATUS_STYLE["pending"])
    return (
        f'<span style="background-color: {s["bg"]}; color: {s["color"]}; border: 1px solid {s["border"]}; '
        f'border-radius: 9999px; padding: 0.25rem 0.7rem; font-size: 0.75rem; font-weight: 700; '
        f'display: inline-flex; align-items: center; gap: 0.35rem; white-space: nowrap;">'
        f'{icon(s["icon"], size=13, color=s["color"])} {s["label"]}</span>'
    )


def _ticket(report_id: int) -> str:
    try:
        return get_report_disposition(report_id).get("tracking_token", f"WBS-{report_id:05d}")
    except Exception:
        return f"WBS-{report_id:05d}"


def _flash(area: str, kind: str, message: str):
    st.session_state[f"share_flash_{area}"] = (kind, message)


def _show_flash(area: str):
    item = st.session_state.pop(f"share_flash_{area}", None)
    if item:
        kind, message = item
        getattr(st, kind)(message)


def _card(ticket: str, title: str, meta: str, badge_html: str) -> str:
    return clean_html(f"""
    <div class="sovereign-card-interactive" style="background-color: #ffffff; border: 1.5px solid #e2e8f0; border-radius: 10px; padding: 1rem 1.25rem; box-shadow: 0 1px 2px rgba(11,15,25,0.04);">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap;">
            <div style="min-width: 0;">
                <div style="font-weight: 700; color: #0b0f19; font-size: 0.96rem; display: flex; align-items: center; gap: 0.45rem;">
                    {icon(ICON_FILE_TEXT, size=18, color="#1d4ed8")}
                    <span>{html.escape(ticket)} : {html.escape(title)}</span>
                </div>
                <div style="color: #64748b; font-size: 0.82rem; margin-top: 0.3rem; margin-left: 1.65rem;">
                    {meta}
                </div>
            </div>
            <div>{badge_html}</div>
        </div>
    </div>
    """)


def _spacer(rem: float = 0.5):
    st.markdown(f"<div style='margin-top: {rem}rem;'></div>", unsafe_allow_html=True)


def _empty_state(message: str, icon_name: str = ICON_INBOX):
    st.markdown(
        clean_html(f"""
        <div style="background-color: #f8fafc; border: 1.5px dashed #cbd5e1; border-radius: 10px; padding: 1.75rem 1.25rem; text-align: center; color: #64748b; font-size: 0.88rem;">
            <div style="margin-bottom: 0.5rem;">{icon(icon_name, size=26, color="#94a3b8")}</div>
            {message}
        </div>
        """),
        unsafe_allow_html=True,
    )


def _code_block(text: str):
    try:
        st.code(text, language="text", wrap_lines=True)
    except TypeError:
        st.code(text, language="text")


def _flow_steps():
    steps = [
        ("Minta akses", "Peminta mengajukan permintaan untuk satu laporan."),
        ("Setujui dan bungkus kunci", "Pemilik membuat kunci simetris acak dan membungkusnya dengan kunci publik RSA peminta."),
        ("Kirim token di luar aplikasi", "Pemilik menyalin token ke WhatsApp atau Email."),
        ("Klaim dan buka", "Peminta menempelkan token, kunci privatnya membuka kunci simetris, laporan terdekripsi."),
    ]
    cells = "".join(
        f"""
        <div style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 0.85rem 1rem;">
            <div style="display: flex; align-items: center; gap: 0.55rem; margin-bottom: 0.35rem;">
                <span style="width: 24px; height: 24px; border-radius: 50%; background-color: #eff6ff; border: 1.5px solid #bfdbfe; color: #1d4ed8; font-family: 'JetBrains Mono', monospace; font-weight: 700; font-size: 0.78rem; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">{i}</span>
                <span style="font-weight: 700; color: #0b0f19; font-size: 0.86rem;">{title}</span>
            </div>
            <div style="font-size: 0.79rem; color: #64748b; line-height: 1.45;">{desc}</div>
        </div>
        """
        for i, (title, desc) in enumerate(steps, start=1)
    )
    st.markdown(
        clean_html(f"""
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 0.75rem; margin-bottom: 1.1rem;">
            {cells}
        </div>
        """),
        unsafe_allow_html=True,
    )


def _design_rationale():
    with st.expander("Dasar rancangan mekanisme berbagi"):
        st.markdown(
            """
**Envelope encryption.** Berkas tidak pernah dienkripsi ulang. Kunci enkripsi laporan (DEK) dibungkus dengan kunci simetris acak per permintaan, sehingga biaya berbagi tetap kecil walaupun video berukuran besar.

**Kunci berbagi per permintaan.** Setiap peminta mendapat kunci sendiri. Mencabut satu peminta tidak memengaruhi peminta lain, dan kunci yang bocor tidak membuka laporan lain.

**RSA-2048 dengan OAEP SHA-256.** Kunci berbagi hanya bisa dibuka oleh kunci privat peminta. Token aman melewati kanal yang tidak tepercaya seperti WhatsApp atau Email.

**Token tidak disimpan di server.** Server hanya menyimpan DEK yang sudah terbungkus. Tanpa token dan kunci privat peminta, isi basis data tidak cukup untuk membuka laporan.

**Terbitkan ulang dan cabut.** Menerbitkan ulang mengganti kunci terbungkus sehingga token lama gugur. Mencabut menghapus kunci terbungkus dari basis data.

**Dasar hukum.** Pembagian hanya terjadi atas persetujuan pemilik data, sesuai prinsip persetujuan dan pembatasan tujuan dalam UU PDP No. 27 Tahun 2022.
            """
        )


# ---------------------------------------------------------------------------
# Tab 1: Jelajah dan minta akses
# ---------------------------------------------------------------------------

def render_request_access_tab(user: dict):
    st.markdown("<div style='margin-top: 0.5rem;'></div>", unsafe_allow_html=True)
    _flow_steps()
    _show_flash("request")

    reports = sharing_service.list_shareable_reports(user["id"])

    if not reports:
        _empty_state("Belum ada laporan milik pengguna lain yang dapat dimintai akses.", ICON_SEARCH)
        _design_rationale()
        return

    st.markdown(
        f"<div style='font-weight: 700; color: #0b0f19; font-size: 0.95rem; margin-bottom: 0.6rem;'>"
        f"Laporan pengguna lain ({len(reports)})</div>",
        unsafe_allow_html=True,
    )

    for rep in reports:
        status = rep["request_status"]
        col_info, col_action = st.columns([4.2, 1.3], vertical_alignment="center")
        with col_info:
            meta = (
                f"Pemilik: <b>{html.escape(rep['owner_username'])}</b> &nbsp;|&nbsp; "
                f"Terkirim: {html.escape(str(rep['created_at']))}"
            )
            st.markdown(
                _card(_ticket(rep["id"]), rep["title"], meta, _status_badge(status) if status else ""),
                unsafe_allow_html=True,
            )
        with col_action:
            if status in (None, "rejected"):
                label = "Minta Akses" if status is None else "Minta Akses Lagi"
                if st.button(label, key=f"btn_req_{rep['id']}", type="primary", use_container_width=True):
                    ok, msg = sharing_service.request_report_access(rep["id"], user["id"])
                    _flash("request", "success" if ok else "warning", msg)
                    st.rerun()
            elif status == "pending":
                st.caption("Menunggu pemilik")
            else:
                st.caption("Buka di tab Status dan Klaim")
        _spacer(0.15)

    _spacer(0.5)
    _design_rationale()


# ---------------------------------------------------------------------------
# Tab 2: Permintaan masuk (pemilik laporan)
# ---------------------------------------------------------------------------

def _render_out_of_band_token(req: dict, token: str):
    ticket = _ticket(req["report_id"])
    st.markdown(
        callout(
            title="Akses disetujui. Kirim token ini di luar aplikasi",
            message=(
                f"Salin teks terenkripsi berikut dan kirimkan secara out-of-band (via WhatsApp atau Email) "
                f"kepada <b>{html.escape(req['requester_username'])}</b>. Token hanya dapat dibuka dengan "
                f"kunci privat akun tersebut."
            ),
            icon_name=ICON_KEY,
            variant="green",
        ),
        unsafe_allow_html=True,
    )
    _code_block(token)

    message_text = (
        f"Token akses laporan SecureReport {ticket}. Tempelkan pada tab Status dan Klaim Akses.\n\n{token}"
    )
    col_wa, col_mail, col_hide = st.columns([1, 1, 1])
    with col_wa:
        st.link_button(
            "Kirim via WhatsApp",
            f"https://wa.me/?text={quote(message_text)}",
            use_container_width=True,
        )
    with col_mail:
        st.link_button(
            "Kirim via Email",
            f"mailto:?subject={quote('Token akses laporan ' + ticket)}&body={quote(message_text)}",
            use_container_width=True,
        )
    with col_hide:
        if st.button("Sembunyikan token", key=f"btn_hide_token_{req['id']}", use_container_width=True):
            st.session_state.pop(f"oob_token_{req['id']}", None)
            st.rerun()
    st.caption("Server tidak menyimpan token ini. Jika hilang, gunakan Terbitkan Ulang Kunci.")


def render_incoming_requests_tab(user: dict):
    st.markdown("<div style='margin-top: 0.5rem;'></div>", unsafe_allow_html=True)
    _show_flash("incoming")

    requests = sharing_service.get_incoming_access_requests(user["id"])
    if not requests:
        _empty_state("Belum ada permintaan akses untuk laporan Anda.")
        return

    pending = sum(1 for r in requests if r["status"] == "pending")
    approved = sum(1 for r in requests if r["status"] == "approved")
    st.markdown(
        f"<div style='font-size: 0.86rem; color: #475569; margin-bottom: 0.75rem;'>"
        f"<b>{pending}</b> menunggu keputusan, <b>{approved}</b> akses aktif.</div>",
        unsafe_allow_html=True,
    )

    for req in requests:
        rid = req["id"]
        meta = (
            f"Peminta: <b>{html.escape(req['requester_username'])}</b> &nbsp;|&nbsp; "
            f"Diajukan: {html.escape(str(req['created_at']))}"
        )
        st.markdown(
            _card(_ticket(req["report_id"]), req["report_title"], meta, _status_badge(req["status"])),
            unsafe_allow_html=True,
        )
        _spacer(0.4)

        if req["status"] == "pending":
            c1, c2, _ = st.columns([1.2, 1, 2.5])
            with c1:
                if st.button("Setujui", key=f"btn_approve_{rid}", type="primary", use_container_width=True):
                    with st.spinner("Membangkitkan kunci simetris dan membungkus dengan RSA-OAEP..."):
                        ok, msg, token = sharing_service.approve_access_request(rid, user["id"])
                    if ok and token:
                        st.session_state[f"oob_token_{rid}"] = token
                        _flash("incoming", "success", "Akses disetujui!")
                    else:
                        _flash("incoming", "error", msg)
                    st.rerun()
            with c2:
                if st.button("Tolak", key=f"btn_reject_{rid}", use_container_width=True):
                    ok, msg = sharing_service.reject_access_request(rid, user["id"])
                    _flash("incoming", "info", msg)
                    st.rerun()

        elif req["status"] == "approved":
            token = st.session_state.get(f"oob_token_{rid}")
            if token:
                _render_out_of_band_token(req, token)
            else:
                st.markdown(
                    clean_html(f"""
                    <div style="font-size: 0.82rem; color: #475569; margin-bottom: 0.5rem;">
                        {icon(ICON_LOCK, size=14, color="#059669")}
                        Kunci laporan sudah terbungkus di server. Token pengiriman tidak disimpan, sehingga tidak dapat ditampilkan lagi.
                    </div>
                    """),
                    unsafe_allow_html=True,
                )
            c1, c2, _ = st.columns([1.4, 1.1, 2.3])
            with c1:
                if st.button("Terbitkan Ulang Kunci", key=f"btn_reissue_{rid}", use_container_width=True,
                             help="Membuat kunci baru. Token lama tidak berlaku lagi."):
                    ok, msg, new_token = sharing_service.reissue_share_key(rid, user["id"])
                    if ok and new_token:
                        st.session_state[f"oob_token_{rid}"] = new_token
                        _flash("incoming", "success", msg)
                    else:
                        _flash("incoming", "error", msg)
                    st.rerun()
            with c2:
                if st.button("Cabut Akses", key=f"btn_revoke_{rid}", use_container_width=True,
                             help="Menghapus kunci terbungkus dari basis data."):
                    ok, msg = sharing_service.reject_access_request(rid, user["id"])
                    st.session_state.pop(f"oob_token_{rid}", None)
                    _flash("incoming", "info", msg)
                    st.rerun()

        _spacer(0.9)


# ---------------------------------------------------------------------------
# Tab 3: Status permintaan dan klaim (peminta)
# ---------------------------------------------------------------------------

def render_shared_report(data: dict, request_id: int):
    """Tampilan laporan yang sudah didekripsi melalui akses berbagi."""
    with st.container(border=True):
        st.markdown(
            clean_html(f"""
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; margin-bottom: 0.6rem;">
                <div>
                    <div style="font-family: 'Merriweather', serif; font-size: 1.15rem; font-weight: 700; color: #0b0f19;">
                        {html.escape(data['title'])}
                    </div>
                    <div style="font-size: 0.82rem; color: #64748b; margin-top: 0.2rem;">
                        {icon(ICON_USER, size=13, color="#1d4ed8")} Pemilik: <b>{html.escape(data['reporter'])}</b>
                        &nbsp;|&nbsp; Terkirim: {html.escape(str(data['created_at']))}
                    </div>
                </div>
                <span class="sovereign-badge badge-verified">
                    {icon(ICON_UNLOCK, size=13, color="#059669")} Dibuka dengan akses berbagi
                </span>
            </div>
            <div style="font-weight: 700; color: #0b0f19; font-size: 0.9rem; margin: 0.9rem 0 0.4rem 0;">Kronologi Peristiwa</div>
            <div class="cipher-plaintext-box">{html.escape(data['chronology']).replace(chr(10), '<br>')}</div>
            """),
            unsafe_allow_html=True,
        )

        files = data["files"]
        _spacer(0.8)
        render_ktp_preview(files["ktp"]["bytes"], _with_ext(files["ktp"]["filename"], (".jpg", ".jpeg", ".png"), ".jpg"))
        render_pdf_preview(files["doc"]["bytes"], _with_ext(files["doc"]["filename"], (".pdf",), ".pdf"))
        render_video_preview(files["video"]["bytes"], _with_ext(files["video"]["filename"], (".mp4",), ".mp4"))

        if st.button("Tutup dan Kunci Kembali", key=f"btn_close_shared_{request_id}", use_container_width=True,
                     help="Menghapus hasil dekripsi dari memori sesi."):
            st.session_state.pop(f"shared_open_{request_id}", None)
            st.rerun()


def _with_ext(name: str, exts: tuple, default: str) -> str:
    return name if name.lower().endswith(exts) else name + default


def render_outgoing_requests_tab(user: dict):
    st.markdown("<div style='margin-top: 0.5rem;'></div>", unsafe_allow_html=True)
    _show_flash("outgoing")

    requests = sharing_service.get_outgoing_access_requests(user["id"])
    if not requests:
        _empty_state("Anda belum mengajukan permintaan akses. Pilih laporan di tab Minta Akses Laporan.", ICON_SEND)
        return

    for req in requests:
        rid = req["id"]
        open_key = f"shared_open_{rid}"

        # Akses dicabut atau berubah: buang hasil dekripsi yang masih ada di sesi
        if req["status"] != "approved" and open_key in st.session_state:
            del st.session_state[open_key]

        meta = (
            f"Pemilik: <b>{html.escape(req['owner_username'])}</b> &nbsp;|&nbsp; "
            f"Diajukan: {html.escape(str(req['created_at']))}"
        )
        st.markdown(
            _card(_ticket(req["report_id"]), req["report_title"], meta, _status_badge(req["status"])),
            unsafe_allow_html=True,
        )
        _spacer(0.4)

        if req["status"] == "pending":
            st.caption("Menunggu keputusan pemilik laporan.")

        elif req["status"] == "rejected":
            st.caption("Permintaan ditolak atau akses dicabut. Anda dapat mengajukan lagi dari tab Minta Akses Laporan.")

        elif req["status"] == "approved":
            if open_key in st.session_state:
                render_shared_report(st.session_state[open_key], rid)
            else:
                with st.expander("Klaim akses laporan", expanded=True):
                    st.markdown(
                        "<p style='font-size: 0.84rem; color: #475569; margin-bottom: 0.5rem;'>"
                        "Tempelkan token Base64 yang Anda terima dari pemilik laporan melalui WhatsApp atau Email. "
                        "Token dibuka dengan kunci privat RSA akun Anda di sisi server dan tidak ditampilkan di layar."
                        "</p>",
                        unsafe_allow_html=True,
                    )
                    with st.form(f"form_claim_{rid}", clear_on_submit=False):
                        pasted = st.text_area(
                            "Token kunci terenkripsi RSA",
                            key=f"claim_token_{rid}",
                            height=120,
                            placeholder="Tempelkan teks Base64 dari pemilik laporan di sini",
                        )
                        submitted = st.form_submit_button(
                            "Klaim Akses Laporan", type="primary", use_container_width=True
                        )
                    if submitted:
                        with st.spinner("Membuka kunci dan mendekripsi laporan..."):
                            ok, msg, bundle = sharing_service.claim_shared_report(
                                rid, user["id"], user.get("rsa_private_key_encrypted", ""), pasted
                            )
                            if ok:
                                ok, msg, data = sharing_service.open_shared_report(rid, user["id"], bundle)
                        if ok:
                            st.session_state[open_key] = data
                            st.rerun()
                        else:
                            st.error(msg)

        _spacer(0.9)