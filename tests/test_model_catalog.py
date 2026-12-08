import io
import json
import unittest
from urllib.error import HTTPError, URLError
from unittest.mock import MagicMock, Mock, patch

from evalve import EvalveError, model_catalog as catalog
from evalve.readiness import NoRedirect


BINDING = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"
PROVIDER_KEY = "sk-disposable-provider-key"


def spec(*ids, **env):
    return {
        "env": {catalog.DECLARATION_ENV: catalog.declaration(BINDING), **env},
        "secret_ids": list(ids),
    }


def secret(secret_id, values, updated=None):
    return 200, {"id": secret_id, "values": values, "updated": updated}


class BindingTest(unittest.TestCase):
    def test_resolves_the_declared_attached_uuid_and_keeps_its_revision(self):
        api = Mock()
        api.request.side_effect = [
            secret(OTHER, {"DATABASE_URL": "unused"}),
            secret(
                BINDING, {"OPENAI_API_KEY": PROVIDER_KEY}, "2026-12-08T12:00:00-08:00"
            ),
        ]
        binding = catalog.read_binding(api, spec(OTHER, BINDING))
        self.assertEqual(
            binding, catalog.ReplayBinding(BINDING, "2026-12-08T20:00:00+00:00", PROVIDER_KEY)
        )
        self.assertNotIn(PROVIDER_KEY, repr(binding))
        self.assertEqual(
            [call.args for call in api.request.call_args_list],
            [
                ("GET", f"/api/v1/secrets/{secret_id}?include_values=true")
                for secret_id in (OTHER, BINDING)
            ],
        )

    def test_a_later_secret_defining_the_same_key_is_ambiguous(self):
        api = Mock()
        api.request.side_effect = [
            secret(BINDING, {"OPENAI_API_KEY": PROVIDER_KEY}),
            secret(OTHER, {"OPENAI_API_KEY": "sk-rival-key"}),
        ]
        with self.assertRaisesRegex(catalog.DiscoveryUnavailable, "ambiguous_binding"):
            catalog.read_binding(api, spec(BINDING, OTHER))

    def test_endpoint_override_is_unsupported_even_when_it_comes_from_a_secret(self):
        api = Mock()
        api.request.return_value = secret(
            BINDING,
            {"OPENAI_API_KEY": PROVIDER_KEY, "OPENAI_BASE_URL": "https://example.invalid/v1"},
        )
        with self.assertRaisesRegex(catalog.DiscoveryUnavailable, "unsupported_provider"):
            catalog.read_binding(api, spec(BINDING))

    def test_an_unreadable_attached_secret_prevents_verification(self):
        api = Mock()
        api.request.side_effect = [
            secret(BINDING, {"OPENAI_API_KEY": PROVIDER_KEY}),
            (403, {"detail": f"Unexpected secret value {PROVIDER_KEY}"}),
        ]
        with self.assertRaisesRegex(catalog.DiscoveryUnavailable, "^binding_unreadable$"):
            catalog.read_binding(api, spec(BINDING, OTHER))


class ProviderTest(unittest.TestCase):
    @patch.object(catalog, "build_opener")
    def test_uses_the_first_party_endpoint_and_returns_only_known_exact_ids(self, opener):
        response = MagicMock(status=200)
        response.__enter__.return_value = response
        listed_ids = [
            "gpt-5.4-mini-2026-03-17",
            "gpt-5.4",
            "gpt-5.4",
            "gpt-5.4-future",
            "gpt-4o-mini",
            "text-embedding-3-small",
            PROVIDER_KEY,
        ]
        response.read.return_value = json.dumps(
            {"data": [{"id": value} for value in listed_ids]}
        ).encode()
        opener.return_value.open.return_value = response
        self.assertEqual(
            catalog.list_compatible_models(PROVIDER_KEY),
            ["gpt-5.4", "gpt-5.4-mini-2026-03-17"],
        )
        proxy, redirect = opener.call_args.args
        self.assertEqual(proxy.proxies, {})
        self.assertIsInstance(redirect, NoRedirect)
        request = opener.return_value.open.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.openai.com/v1/models")
        self.assertEqual(request.get_method(), "GET")
        self.assertEqual(request.get_header("Authorization"), f"Bearer {PROVIDER_KEY}")

    @patch.object(catalog, "build_opener")
    def test_refusals_and_outages_are_reported_without_provider_error_text(self, opener):
        for status, expected in (
            (401, "credential_restricted"),
            (403, "credential_restricted"),
            (302, "provider_unavailable"),
            (503, "provider_unavailable"),
        ):
            with self.subTest(status=status):
                opener.return_value.open.side_effect = HTTPError(
                    "https://api.openai.com/v1/models", status, PROVIDER_KEY,
                    {}, io.BytesIO(PROVIDER_KEY.encode()),
                )
                with self.assertRaisesRegex(catalog.DiscoveryUnavailable, f"^{expected}$"):
                    catalog.list_compatible_models(PROVIDER_KEY)
        opener.return_value.open.side_effect = URLError(PROVIDER_KEY)
        with self.assertRaisesRegex(catalog.DiscoveryUnavailable, "^provider_unavailable$"):
            catalog.list_compatible_models(PROVIDER_KEY)


class PublicationTest(unittest.TestCase):
    def test_retries_the_same_catalog_write_after_a_lost_response(self):
        api = Mock()
        api.request.side_effect = [EvalveError("Connection lost"), (204, None)]
        path = "/evalve/v1/agent-versions/version/model-catalog/attempts/request/result"
        body = {"attempt_number": 5, "status": "unavailable"}
        self.assertEqual(catalog.put_catalog(api, path, "Could not publish", body), (204, None))
        self.assertEqual(
            [attempt.args for attempt in api.request.call_args_list],
            [("PUT", path, body), ("PUT", path, body)],
        )
