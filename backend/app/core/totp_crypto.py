import base64

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.core.config import get_settings

_HKDF_SALT = b"finsight-totp-v1"
_HKDF_INFO = b"totp-secret-encryption"


def _fernet_from_material(material: bytes) -> Fernet:
    derived = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=_HKDF_SALT,
        info=_HKDF_INFO,
    ).derive(material)
    return Fernet(base64.urlsafe_b64encode(derived))


def get_totp_fernet() -> Fernet:
    settings = get_settings()
    configured = settings.totp_encryption_key.strip()
    if configured:
        try:
            return Fernet(configured.encode("utf-8"))
        except Exception:
            return _fernet_from_material(configured.encode("utf-8"))
    return _fernet_from_material(settings.jwt_secret.encode("utf-8"))


def encrypt_totp_secret(secret: str) -> str:
    return get_totp_fernet().encrypt(secret.encode("utf-8")).decode("utf-8")


def decrypt_totp_secret(stored: str | None) -> str | None:
    if not stored:
        return None
    try:
        return get_totp_fernet().decrypt(stored.encode("utf-8")).decode("utf-8")
    except InvalidToken:
        # Pre-migration rows and tests may still hold a raw base32 secret.
        return stored
    except Exception:
        return stored


def totp_secret_is_encrypted(stored: str | None) -> bool:
    if not stored:
        return False
    try:
        get_totp_fernet().decrypt(stored.encode("utf-8"))
        return True
    except Exception:
        return False
