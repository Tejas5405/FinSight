from typing import Literal

from pydantic import EmailStr, Field, field_validator

from app.schemas.common import ContractModel


class LoginRequest(ContractModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)

    @field_validator("password")
    @classmethod
    def validate_bcrypt_byte_length(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("Password must not exceed 72 UTF-8 bytes.")
        return value


class AuthUser(ContractModel):
    id: str
    email: EmailStr
    fullName: str
    role: str
    mode: Literal["demo", "authenticated"] = "authenticated"


class LoginResponse(ContractModel):
    accessToken: str
    user: AuthUser
