"""Tests for scripts/mosaic_upload.py: its helpers, and whole uploads against a fake Mosaic
backend on a random local port. Standard library only.

Run from the repo root: python3 -m unittest discover plugins/mosaic/tests
"""

import contextlib
import io
import json
import os
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

import mosaic_upload as mu  # noqa: E402

SESSION = "a37ad8e8-bf57-4849-8198-2d5f2cd88a6a"
TOKEN = "token-123"
TRANSCRIPT = (
    json.dumps({"type": "user", "sessionId": SESSION, "message": {"content": "Fix the bug"}})
    + "\n"
).encode()


class FakeMosaic:
    """A fake Mosaic backend that records each request. login_key is the key it accepts;
    upload_answer is what the upload returns: (status, JSON body)."""

    def __init__(self):
        self.login_key = "test123"
        self.upload_answer = (200, [{"filename": "x.jsonl", "id": 7, "error": None, "retry": False}])
        self.requests = []  # (method, path, headers, body)
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def answer(self, status, body=None, headers=()):
                data = b"" if body is None else json.dumps(body).encode()
                self.send_response(status)
                for name, value in headers:
                    self.send_header(name, value)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self):
                fake.requests.append(("GET", self.path, dict(self.headers), b""))
                if self.path == "/healthz":
                    self.answer(200, {"status": "ok"})
                else:
                    self.answer(404, {"detail": "Not Found"})

            def do_POST(self):
                body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
                fake.requests.append(("POST", self.path, dict(self.headers), body))
                if self.path == "/auth/login":
                    if json.loads(body).get("key") != fake.login_key:
                        self.answer(401, {"detail": "Wrong login key"})
                    else:
                        cookie = f"{mu.LOGIN_SESSION_COOKIE}={TOKEN}; HttpOnly; Path=/; SameSite=lax; Secure"
                        self.answer(204, headers=[("Set-Cookie", cookie)])
                elif self.path == "/auth/logout":
                    self.answer(204)
                elif self.path == "/api/runs/import/files":
                    if self.headers.get("Cookie") != f"{mu.LOGIN_SESSION_COOKIE}={TOKEN}":
                        self.answer(401, {"detail": "Log in first"})
                    else:
                        self.answer(*fake.upload_answer)
                else:
                    self.answer(404, {"detail": "Not Found"})

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def paths(self):
        return [(method, path) for method, path, _, _ in self.requests]

    def close(self):
        self.server.shutdown()
        self.server.server_close()


def run(argv, env):
    """Run main() and return (exit code, stdout, stderr)."""
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = mu.main(argv, env)
    return code, out.getvalue(), err.getvalue()


class SettingsTest(unittest.TestCase):
    def test_a_login_key_is_required(self):
        with self.assertRaises(mu.MosaicError) as raised:
            mu.read_settings({})
        self.assertIn("MOSAIC_LOGIN_KEY", str(raised.exception))

    def test_local_mosaic_is_the_default(self):
        settings = mu.read_settings({"MOSAIC_LOGIN_KEY": "k"})
        self.assertEqual(settings, mu.Settings("http://localhost:3000", "http://localhost:8000", "k"))

    def test_the_backend_of_a_deployed_mosaic_is_its_be_host(self):
        settings = mu.read_settings(
            {"MOSAIC_LOGIN_KEY": "k", "MOSAIC_URL": "https://mosaic.ivia.isginf.ch/"}
        )
        self.assertEqual(settings.frontend, "https://mosaic.ivia.isginf.ch")
        self.assertEqual(settings.api, "https://be.mosaic.ivia.isginf.ch")

    def test_a_local_backend_follows_vite_backend_port(self):
        settings = mu.read_settings({"MOSAIC_LOGIN_KEY": "k", "VITE_BACKEND_PORT": "8001"})
        self.assertEqual(settings.api, "http://localhost:8001")

    def test_a_run_is_public_when_either_address_is_remote(self):
        local = mu.Settings("http://localhost:3000", "http://localhost:8000", "k")
        self.assertFalse(mu.is_public(local))
        self.assertTrue(mu.is_public(local._replace(frontend="https://mosaic.example.org")))
        self.assertTrue(mu.is_public(local._replace(api="https://be.mosaic.example.org")))

    def test_an_api_url_can_be_set(self):
        settings = mu.read_settings({"MOSAIC_LOGIN_KEY": "k", "MOSAIC_API_URL": "http://localhost:8001"})
        self.assertEqual(settings.api, "http://localhost:8001")

    def test_a_non_local_http_url_is_refused(self):
        for name in ("MOSAIC_URL", "MOSAIC_API_URL"):
            with self.subTest(name), self.assertRaises(mu.MosaicError) as raised:
                mu.read_settings({"MOSAIC_LOGIN_KEY": "k", name: "http://mosaic.example.org"})
            self.assertIn("unencrypted", str(raised.exception))

    def test_a_url_needs_a_scheme_and_host(self):
        with self.assertRaises(mu.MosaicError):
            mu.read_settings({"MOSAIC_LOGIN_KEY": "k", "MOSAIC_URL": "mosaic.example.org"})

    def test_local_hosts(self):
        for url in ("http://localhost:3000", "http://127.0.0.1", "http://[::1]:8000", "http://app.localhost"):
            self.assertTrue(mu.is_local(url), url)
        for url in ("https://mosaic.ivia.isginf.ch", "http://localhost.example.org"):
            self.assertFalse(mu.is_local(url), url)


class FindTranscriptTest(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        self.env = {"CLAUDE_CONFIG_DIR": self.home.name}
        self.project = Path(self.home.name, "projects", "-Users-c-mac-agent-debugger")
        self.project.mkdir(parents=True)

    def tearDown(self):
        self.home.cleanup()

    def write(self, name, mtime=None):
        path = self.project / name
        path.write_bytes(TRANSCRIPT)
        if mtime is not None:
            os.utime(path, (mtime, mtime))
        return path

    def test_by_session_id_in_any_project_folder(self):
        path = self.write(f"{SESSION}.jsonl")
        self.assertEqual(mu.find_transcript(SESSION, self.env), path)

    def test_the_session_id_can_come_from_the_environment(self):
        path = self.write(f"{SESSION}.jsonl")
        env = {**self.env, "CLAUDE_CODE_SESSION_ID": SESSION}
        self.assertEqual(mu.find_transcript("", env), path)

    def test_a_sub_agent_transcript_is_never_matched(self):
        sub = self.project / SESSION / "subagents"
        sub.mkdir(parents=True)
        (sub / f"{SESSION}.jsonl").write_bytes(TRANSCRIPT)
        with self.assertRaises(mu.MosaicError):
            mu.find_transcript(SESSION, self.env)

    def test_a_session_id_that_isnt_a_uuid_is_refused(self):
        with self.assertRaises(mu.MosaicError) as raised:
            mu.find_transcript("../../etc/passwd", self.env)
        self.assertIn("not a Claude Code session id", str(raised.exception))

    def test_without_a_session_id_nothing_is_guessed(self):
        self.write("newest.jsonl")
        with self.assertRaises(mu.MosaicError) as raised:
            mu.find_transcript(None, self.env)
        self.assertIn("nothing was uploaded", str(raised.exception))

    def test_no_transcript_for_the_session(self):
        with self.assertRaises(mu.MosaicError) as raised:
            mu.find_transcript(SESSION, self.env)
        self.assertIn(f"no Claude Code transcript for session {SESSION}", str(raised.exception))


class HelpersTest(unittest.TestCase):
    def test_size_over_the_limit_names_the_size(self):
        with tempfile.NamedTemporaryFile(suffix=".jsonl") as file:
            file.truncate(mu.MAX_BYTES + 1024 * 1024)
            with self.assertRaises(mu.MosaicError) as raised:
                mu.check_size(Path(file.name))
        self.assertEqual(
            str(raised.exception),
            "This Claude Code transcript is 6.0 MB; Mosaic accepts at most 5 MB per file.",
        )

    def test_multipart_body_holds_the_file(self):
        body, content_type = mu.build_multipart("files", "s.jsonl", b"line\n")
        boundary = content_type.split("boundary=")[1]
        self.assertTrue(content_type.startswith("multipart/form-data; boundary="))
        self.assertIn(b'name="files"; filename="s.jsonl"', body)
        self.assertIn(b"\r\n\r\nline\n\r\n", body)
        self.assertTrue(body.endswith(f"--{boundary}--\r\n".encode()))

    def test_login_session_token_from_set_cookie(self):
        headers = ["other=1; Path=/", f"{mu.LOGIN_SESSION_COOKIE}=abc; HttpOnly; Secure; Path=/"]
        self.assertEqual(mu.login_session_token(headers), "abc")
        self.assertIsNone(mu.login_session_token(["other=1"]))

    def test_an_import_error_is_quoted_and_retry_is_suggested(self):
        answer = mu.Answer(200, json.dumps([{"id": None, "error": "Database down", "retry": True}]).encode(), [])
        with self.assertRaises(mu.MosaicError) as raised:
            mu.read_upload_answer(answer)
        self.assertEqual(
            str(raised.exception),
            "Mosaic couldn't import the transcript: Database down; try again in a moment.",
        )

    def test_another_status_shows_its_detail(self):
        answer = mu.Answer(413, b'{"detail": "Upload at most 20 files at once"}', [])
        with self.assertRaises(mu.MosaicError) as raised:
            mu.read_upload_answer(answer)
        self.assertIn("HTTP 413", str(raised.exception))
        self.assertIn("Upload at most 20 files", str(raised.exception))


class UploadTest(unittest.TestCase):
    """Whole runs of main() against FakeMosaic."""

    def setUp(self):
        self.mosaic = FakeMosaic()
        self.dir = tempfile.TemporaryDirectory()
        self.transcript = Path(self.dir.name, "session.jsonl")
        self.transcript.write_bytes(TRANSCRIPT)
        self.env = {
            "MOSAIC_LOGIN_KEY": "test123",
            "MOSAIC_URL": "http://localhost:3000",
            "MOSAIC_API_URL": self.mosaic.url,
        }

    def tearDown(self):
        self.mosaic.close()
        self.dir.cleanup()

    def upload(self, env=None, *extra):
        return run(["--transcript", str(self.transcript), *extra], self.env if env is None else env)

    def test_upload_prints_the_run_link_and_logs_out(self):
        code, out, err = self.upload()
        self.assertEqual((code, err), (0, ""))
        self.assertEqual(out.splitlines()[-1], "Run: http://localhost:3000/runs/7")
        self.assertEqual(
            self.mosaic.paths(),
            [
                ("GET", "/healthz"),
                ("POST", "/auth/login"),
                ("POST", "/api/runs/import/files"),
                ("POST", "/auth/logout"),
            ],
        )
        _, _, headers, body = self.mosaic.requests[2]
        self.assertIn(b'filename="session.jsonl"', body)
        self.assertIn(TRANSCRIPT, body)
        self.assertEqual(self.mosaic.requests[3][2].get("Cookie"), f"{mu.LOGIN_SESSION_COOKIE}={TOKEN}")

    def test_the_login_key_is_never_printed(self):
        for env in (self.env, {**self.env, "MOSAIC_LOGIN_KEY": "wrong-secret"}):
            _, out, err = self.upload(env)
            self.assertNotIn(env["MOSAIC_LOGIN_KEY"], out + err)

    def test_a_wrong_login_key(self):
        code, _, err = self.upload({**self.env, "MOSAIC_LOGIN_KEY": "wrong"})
        self.assertEqual(code, 1)
        self.assertEqual(err.strip(), "Mosaic refused the login key; check MOSAIC_LOGIN_KEY.")
        self.assertNotIn(("POST", "/api/runs/import/files"), self.mosaic.paths())

    def test_an_import_error_is_shown_and_still_logs_out(self):
        message = "This transcript has no message from you."
        self.mosaic.upload_answer = (200, [{"filename": "s.jsonl", "id": None, "error": message, "retry": False}])
        code, _, err = self.upload()
        self.assertEqual(code, 1)
        self.assertEqual(err.strip(), "Mosaic couldn't import the transcript: This transcript has no message from you.")
        self.assertEqual(self.mosaic.paths()[-1], ("POST", "/auth/logout"))

    def test_mosaic_unreachable(self):
        self.mosaic.close()
        code, _, err = self.upload()
        self.assertEqual(code, 1)
        self.assertIn(f"Mosaic can't be reached at {self.mosaic.url}", err)

    def test_not_a_mosaic_backend(self):
        env = {**self.env, "MOSAIC_API_URL": self.mosaic.url + "/nothing-here"}
        code, _, err = self.upload(env)
        self.assertEqual(code, 1)
        self.assertIn("doesn't look like a Mosaic backend (HTTP 404)", err)

    def test_too_large_sends_nothing(self):
        with open(self.transcript, "r+b") as file:
            file.truncate(mu.MAX_BYTES + 1)
        code, _, err = self.upload()
        self.assertEqual(code, 1)
        self.assertIn("Mosaic accepts at most 5 MB per file", err)
        self.assertEqual(self.mosaic.requests, [])

    def test_a_public_mosaic_needs_confirmation_before_anything_is_sent(self):
        env = {"MOSAIC_LOGIN_KEY": "test123", "MOSAIC_URL": "https://mosaic.example.invalid"}
        code, _, err = self.upload(env)
        self.assertEqual(code, 3)
        self.assertIn("readable by anyone without a login", err)
        self.assertEqual(self.mosaic.requests, [])

    def test_a_remote_frontend_with_a_local_backend_also_needs_confirmation(self):
        env = {**self.env, "MOSAIC_URL": "https://mosaic.example.invalid"}
        code, _, err = self.upload(env)
        self.assertEqual(code, 3)
        self.assertEqual(self.mosaic.requests, [])

    def test_confirmed_public_upload_goes_ahead(self):
        # A real public Mosaic is never contacted: the confirmed upload fails to connect.
        env = {"MOSAIC_LOGIN_KEY": "test123", "MOSAIC_URL": "https://mosaic.example.invalid"}
        code, _, err = self.upload(env, "--public-ok")
        self.assertEqual(code, 1)
        self.assertIn("Mosaic can't be reached at https://be.mosaic.example.invalid", err)

    def test_no_settings(self):
        code, _, err = self.upload({})
        self.assertEqual(code, 1)
        self.assertIn("Set MOSAIC_LOGIN_KEY", err)

    def test_every_error_is_one_sentence(self):
        for env in ({}, {**self.env, "MOSAIC_LOGIN_KEY": "wrong"}):
            _, _, err = self.upload(env)
            self.assertEqual(err.strip().count(". "), 0, err)
            self.assertTrue(err.strip().endswith("."), err)

    def test_a_missing_file(self):
        code, _, err = run(["--transcript", "/no/such/file.jsonl"], self.env)
        self.assertEqual(code, 1)
        self.assertIn("There is no file at /no/such/file.jsonl", err)


if __name__ == "__main__":
    unittest.main()
