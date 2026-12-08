"""The version-scoped OpenAI model catalog for the StudyBot replay profile."""

import json


DECLARATION_ENV = "EVALVE_OPENAI_DISCOVERY"
OPENAI_KEY_ENV = "OPENAI_API_KEY"
OPENAI_BASE_URL = "https://api.openai.com/v1"
STUDYBOT_PROFILE = {
    "schema_version": 1,
    "provider": "openai",
    "base_url": OPENAI_BASE_URL,
    "key_env": OPENAI_KEY_ENV,
    "generation_api": "chat_completions",
    "required_features": ["text_output", "function_calling"],
}


def declaration(secret_id: str) -> str:
    """Keep the binding and compatibility declaration in the run spec fingerprint."""
    return json.dumps({**STUDYBOT_PROFILE, "secret_id": secret_id}, separators=(",", ":"))
