"""Errors with a stable code the frontend can react to."""


class AppError(Exception):
    status_code = 400

    def __init__(self, message: str, code: str = "bad_request", status_code: int | None = None, details: dict | None = None):
        super().__init__(message)
        self.message = message
        self.code = code
        if status_code is not None:
            self.status_code = status_code
        self.details = details or {}

    def to_dict(self) -> dict:
        return {"error": {"code": self.code, "message": self.message, **({"details": self.details} if self.details else {})}}


class NotFoundError(AppError):
    status_code = 404

    def __init__(self, message: str = "Not found"):
        super().__init__(message, code="not_found")


class OllamaUnavailableError(AppError):
    status_code = 503

    def __init__(self, url: str):
        super().__init__(
            f"Cannot reach Ollama at {url}. Start Ollama (open the Ollama app or run 'ollama serve') and try again.",
            code="ollama_unavailable",
        )


class ModelMissingError(AppError):
    status_code = 409

    def __init__(self, model: str, purpose: str = "this assistant", alternative: str | None = None):
        msg = f"The model '{model}' is not installed. Install it with: ollama pull {model}"
        details = {"model": model, "purpose": purpose, "install_command": f"ollama pull {model}"}
        if alternative:
            details["alternative"] = alternative
        super().__init__(msg, code="model_missing", details=details)
