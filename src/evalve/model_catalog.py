"""The version-scoped OpenAI model catalog for the StudyBot replay profile."""

import json
from dataclasses import dataclass, field
from datetime import datetime, timezone
from hashlib import sha256
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, Request, build_opener
from uuid import UUID, uuid4

from evalve import EvalveError
from evalve.readiness import NoRedirect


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
OPENAI_MODELS = frozenset(
    {
        "gpt-5.4",
        "gpt-5.4-2026-03-05",
        "gpt-5.4-mini",
        "gpt-5.4-mini-2026-03-17",
    }
)
OPENAI_REPLY_BYTES = 2 * 1024 * 1024
OPENAI_TIMEOUT = 15
UNAVAILABLE_MESSAGES = {
    "ambiguous_binding": "the OpenAI replay binding is ambiguous",
    "unsupported_provider": "the OpenAI endpoint or replay profile could not be verified",
    "binding_unreadable": "Kitaru did not provide a readable replay binding",
    "credential_restricted": "OpenAI refused to list models for the replay credential",
    "provider_unavailable": "the OpenAI model list could not be reached or read",
}


class DiscoveryUnavailable(Exception):
    """An unavailable result with a reason from the catalog API contract."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class ReplayBinding:
    id: str
    revision: str | None
    key: str = field(repr=False)


def declaration(secret_id: str) -> str:
    """Keep the binding and compatibility declaration in the run spec fingerprint."""
    return json.dumps({**STUDYBOT_PROFILE, "secret_id": secret_id}, separators=(",", ":"))


def is_uuid(value) -> bool:
    if not isinstance(value, str):
        return False
    try:
        return str(UUID(value)) == value
    except ValueError:
        return False


def declared_secret(spec: dict) -> str:
    env = spec.get("env")
    raw = env.get(DECLARATION_ENV) if isinstance(env, dict) else None
    try:
        config = json.loads(raw) if isinstance(raw, str) else None
    except (ValueError, RecursionError):
        config = None
    if not isinstance(config, dict):
        raise DiscoveryUnavailable("ambiguous_binding")
    secret_id = config.get("secret_id")
    if not is_uuid(secret_id):
        raise DiscoveryUnavailable("ambiguous_binding")
    if config != {**STUDYBOT_PROFILE, "secret_id": secret_id}:
        raise DiscoveryUnavailable("unsupported_provider")
    return secret_id


def check_endpoint(env: dict) -> None:
    for name, value in env.items():
        name = name.upper()
        if name in {"OPENAI_BASE_URL", "OPENAI_API_BASE"} and value not in (
            OPENAI_BASE_URL,
            OPENAI_BASE_URL + "/",
        ):
            raise DiscoveryUnavailable("unsupported_provider")
        if name in {"OPENAI_ORG_ID", "OPENAI_PROJECT_ID"}:
            raise DiscoveryUnavailable("unsupported_provider")


def read_binding(api, spec: dict) -> ReplayBinding:
    """Resolve the attached key by UUID, checking that no replay env can shadow it."""
    secret_id = declared_secret(spec)
    env = spec["env"]
    ids = spec.get("secret_ids")
    if (
        not isinstance(ids, list)
        or not all(is_uuid(item) for item in ids)
        or ids.count(secret_id) != 1
    ):
        raise DiscoveryUnavailable("ambiguous_binding")
    if any(name.upper() == OPENAI_KEY_ENV for name in env):
        raise DiscoveryUnavailable("ambiguous_binding")
    check_endpoint(env)
    binding = None
    for attached in dict.fromkeys(ids):
        # Kitaru metadata does not include the env names, so the other attached
        # secrets must also be checked for definitions that can shadow this key.
        try:
            status, secret = api.request(
                "GET", f"/api/v1/secrets/{attached}?include_values=true"
            )
        except EvalveError:
            raise DiscoveryUnavailable("binding_unreadable") from None
        if status != 200 or not isinstance(secret, dict) or secret.get("id") != attached:
            raise DiscoveryUnavailable("binding_unreadable")
        values = secret.get("values")
        if not isinstance(values, dict):
            raise DiscoveryUnavailable("binding_unreadable")
        if any(name.upper() == DECLARATION_ENV for name in values):
            raise DiscoveryUnavailable("ambiguous_binding")
        check_endpoint(values)
        key_names = [name for name in values if name.upper() == OPENAI_KEY_ENV]
        if not key_names:
            continue
        if attached != secret_id or key_names != [OPENAI_KEY_ENV]:
            raise DiscoveryUnavailable("ambiguous_binding")
        key = values[OPENAI_KEY_ENV]
        if (
            not isinstance(key, str)
            or not key
            or not key.isascii()
            or any(char.isspace() or not char.isprintable() for char in key)
        ):
            raise DiscoveryUnavailable("binding_unreadable")
        updated = secret.get("updated")
        revision = None
        if updated is not None:
            try:
                timestamp = datetime.fromisoformat(updated)
                if timestamp.utcoffset() is None:
                    raise ValueError
                revision = timestamp.astimezone(timezone.utc).isoformat()
            except (TypeError, ValueError, OverflowError):
                raise DiscoveryUnavailable("binding_unreadable") from None
        binding = ReplayBinding(attached, revision, key)
    if binding is None:
        raise DiscoveryUnavailable("ambiguous_binding")
    return binding


def list_compatible_models(key: str) -> list[str]:
    """Intersect provider visibility with documented compatibility for StudyBot."""
    request = Request(
        OPENAI_BASE_URL + "/models",
        headers={"Accept": "application/json", "Authorization": f"Bearer {key}"},
    )
    opener = build_opener(ProxyHandler({}), NoRedirect())
    try:
        with opener.open(request, timeout=OPENAI_TIMEOUT) as response:
            if response.status != 200:
                raise DiscoveryUnavailable("provider_unavailable")
            raw = response.read(OPENAI_REPLY_BYTES + 1)
        reply = json.loads(raw) if len(raw) <= OPENAI_REPLY_BYTES else None
    except HTTPError as error:
        error.close()
        reason = (
            "credential_restricted" if error.code in (401, 403) else "provider_unavailable"
        )
        raise DiscoveryUnavailable(reason) from None
    except (URLError, OSError, HTTPException, ValueError, RecursionError):
        raise DiscoveryUnavailable("provider_unavailable") from None
    models = reply.get("data") if isinstance(reply, dict) else None
    if not isinstance(models, list) or any(
        not isinstance(model, dict) or not isinstance(model.get("id"), str)
        for model in models
    ):
        raise DiscoveryUnavailable("provider_unavailable")
    return sorted(OPENAI_MODELS.intersection(model["id"] for model in models))


def fingerprint(version: dict) -> str:
    """Match SC-712's fingerprint of Kitaru's returned run spec and capabilities."""
    source = {"run_spec": version.get("run_spec"), "capabilities": version.get("capabilities")}
    canonical = json.dumps(source, sort_keys=True, separators=(",", ":"))
    return sha256(canonical.encode()).hexdigest()


def put_catalog(api, path: str, error_message: str, body=None) -> tuple[int, object]:
    # SC-712 identifies a retry by the request UUID and accepts the same result twice.
    try:
        status, reply = api.request("PUT", path, body)
    except EvalveError:
        status, reply = 503, None
    if status not in (502, 503, 504):
        return status, reply
    try:
        return api.request("PUT", path, body)
    except EvalveError:
        raise EvalveError(error_message) from None


def discover(api, version_id: str) -> str:
    """Reserve and publish one discovery result for the exact registered version."""
    if not is_uuid(version_id):
        raise EvalveError("Model discovery needs the agent version UUID.")
    status, version = api.request("GET", f"/api/v1/agent-versions/{version_id}")
    if status != 200 or not isinstance(version, dict) or version.get("id") != version_id:
        raise EvalveError(f"Could not read the registered agent version (HTTP {status}).")
    spec = version.get("run_spec")
    env = spec.get("env") if isinstance(spec, dict) else None
    if not isinstance(env, dict) or DECLARATION_ENV not in env:
        raise EvalveError(
            "Model discovery is unavailable for a version without an OpenAI replay declaration."
        )

    request_id = str(uuid4())
    path = f"/evalve/v1/agent-versions/{version_id}/model-catalog/attempts/{request_id}"
    reserve_error = "Could not reserve model discovery with the Evalve backend."
    status, attempt = put_catalog(api, path, reserve_error)
    if status in (401, 403):
        raise EvalveError(
            "Model discovery requires the Kitaru API key of the agent version owner."
        )
    if status != 200 or not isinstance(attempt, dict):
        raise EvalveError(f"{reserve_error} HTTP {status}.")
    number = attempt.get("attempt_number")
    can_publish = attempt.get("can_publish_models")
    if (
        attempt.get("request_id") != request_id
        or type(number) is not int
        or not 0 < number < 2**63
        or type(can_publish) is not bool
    ):
        raise EvalveError("The Evalve backend returned an invalid model discovery reservation.")
    spec_hash = fingerprint(version)
    if attempt.get("run_spec_fingerprint") != spec_hash:
        raise EvalveError(
            "The agent version changed before discovery. Refresh the model catalog again."
        )

    result = {"attempt_number": number, "provider": "openai"}
    try:
        if not can_publish:
            raise DiscoveryUnavailable("binding_unreadable")
        binding = read_binding(api, spec)
        model_ids = list_compatible_models(binding.key)
    except DiscoveryUnavailable as error:
        result.update(status="unavailable", reason=error.reason)
        outcome = f"unavailable ({UNAVAILABLE_MESSAGES[error.reason]})"
    else:
        result.update(
            status="discovered",
            run_spec_fingerprint=spec_hash,
            binding_id=binding.id,
            credential_revision=binding.revision,
            models=[{"id": model_id} for model_id in model_ids],
        )
        outcome = (
            f"ready ({len(model_ids)} found)"
            if model_ids
            else "empty (no compatible models)"
        )

    publication_error = "Could not publish the model discovery result."
    status, _ = put_catalog(api, path + "/result", publication_error, result)
    if status == 409:
        raise EvalveError(
            "The replay binding changed or another result is newer. Refresh the model catalog again."
        )
    if status != 204:
        raise EvalveError(f"{publication_error} HTTP {status}.")
    return outcome
