from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=100)
    password: str = Field(..., min_length=1, max_length=200)
    portal: str = Field(default="pelapor", pattern="^(pelapor|investigator)$")


class RegisterRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=64)
    password: str = Field(..., min_length=6, max_length=200)


class DispositionUpdateRequest(BaseModel):
    status: str = Field(..., min_length=1, max_length=120)
    notes: str = Field(default="", max_length=5000)
    decision_number: str = Field(default="", max_length=120)
    verdict_category: str = Field(default="", max_length=200)


class AccessRequestCreate(BaseModel):
    report_id: int = Field(..., ge=1)


class ClaimShareRequest(BaseModel):
    token_b64: str = Field(..., min_length=1, max_length=4096)
