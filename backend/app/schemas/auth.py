from typing import Literal

from pydantic import EmailStr, Field, field_validator

from app.schemas.common import ContractModel


def _validate_bcrypt_byte_length(value: str) -> str:
    if len(value.encode("utf-8")) > 72:
        raise ValueError("Password must not exceed 72 UTF-8 bytes.")
    return value


class GoogleLoginRequest(ContractModel):
    credential: str = Field(min_length=1, max_length=8192)


class AuthConfigResponse(ContractModel):
    google_enabled: bool


class LoginRequest(ContractModel):
    email: EmailStr | None = None
    password: str | None = Field(default=None, min_length=1, max_length=128)
    totpCode: str | None = Field(default=None, min_length=6, max_length=8)
    mfaToken: str | None = None

    @field_validator("password")
    @classmethod
    def validate_bcrypt_byte_length(cls, value: str | None) -> str | None:
        if value is None:
            return value
        return _validate_bcrypt_byte_length(value)


class RegisterRequest(ContractModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    fullName: str = Field(min_length=2, max_length=120)
    role: str = Field(default="Cloud FinOps Engineer", min_length=2, max_length=80)

    @field_validator("password")
    @classmethod
    def validate_bcrypt_byte_length(cls, value: str) -> str:
        return _validate_bcrypt_byte_length(value)


class PasswordResetRequest(ContractModel):
    email: EmailStr


class PasswordResetConfirmRequest(ContractModel):
    token: str = Field(min_length=8, max_length=256)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("password")
    @classmethod
    def validate_bcrypt_byte_length(cls, value: str) -> str:
        return _validate_bcrypt_byte_length(value)


class PasswordChangeRequest(ContractModel):
    currentPassword: str = Field(default="", max_length=128)
    newPassword: str = Field(min_length=8, max_length=128)

    @field_validator("currentPassword", "newPassword")
    @classmethod
    def validate_bcrypt_byte_length(cls, value: str) -> str:
        return _validate_bcrypt_byte_length(value)


class AccountDeleteRequest(ContractModel):
    password: str = Field(default="", max_length=128)
    confirmEmail: str | None = Field(default=None, max_length=320)

    @field_validator("password")
    @classmethod
    def validate_bcrypt_byte_length(cls, value: str) -> str:
        return _validate_bcrypt_byte_length(value)


class TotpCodeRequest(ContractModel):
    totpCode: str = Field(min_length=6, max_length=8)


class MfaLoginRequest(ContractModel):
    mfaToken: str = Field(min_length=8)
    totpCode: str = Field(min_length=6, max_length=8)


class MfaDisableRequest(ContractModel):
    password: str = Field(default="", max_length=128)
    totpCode: str = Field(min_length=6, max_length=8)

    @field_validator("password")
    @classmethod
    def validate_bcrypt_byte_length(cls, value: str) -> str:
        return _validate_bcrypt_byte_length(value)


class AuthUser(ContractModel):
    id: str
    email: EmailStr
    fullName: str
    role: str
    mode: Literal["demo", "authenticated"] = "authenticated"
    hasPassword: bool = True


class LoginResponse(ContractModel):
    # Session JWT is issued only as an HttpOnly cookie; keep the field for route plumbing.
    accessToken: str | None = Field(default=None, exclude=True)
    user: AuthUser | None = None
    mfaRequired: bool = False
    mfaToken: str | None = None


class MessageResponse(ContractModel):
    detail: str


class MfaEnrollResponse(ContractModel):
    secret: str
    otpauthUrl: str
    mfaEnabled: bool = False


class MfaStatusResponse(ContractModel):
    mfaEnabled: bool
