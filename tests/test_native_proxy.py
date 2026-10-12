import importlib.util, json, os, tempfile, unittest, urllib.request
from pathlib import Path
spec = importlib.util.spec_from_file_location('host', Path(__file__).resolve().parents[1] / 'native' / 'host.py')
host = importlib.util.module_from_spec(spec); spec.loader.exec_module(host)

BASE = {'schemaVersion': 1, 'timeoutSeconds': 110, 'api': {'protocol': 'responses', 'baseURL': 'https://api.example.com/v1',
        'model': 'm', 'apiKey': 'sk-test', 'maxOutputTokens': 256}}


class Capture:
    def __init__(self): self.timeout = None
    def open(self, request, timeout=None):
        self.timeout = timeout
        raise OSError('stop')


class NativeProxyTests(unittest.TestCase):
    def test_proxy_validation(self):
        for ok in ('http://127.0.0.1:7890', 'http://localhost:1087/', 'http://[::1]:8080'):
            self.assertTrue(host.proxy_valid(ok), ok)
        for bad in ('http://10.0.0.2:7890', 'https://127.0.0.1:7890', 'http://127.0.0.1', 'http://u:p@127.0.0.1:1',
                    'http://127.0.0.1:1/x', 'socks5://127.0.0.1:1080', 'http://127.0.0.1:99999', 5):
            self.assertFalse(host.proxy_valid(bad), bad)

    def test_config_accepts_only_valid_proxy(self):
        good = json.loads(json.dumps(BASE)); good['api']['proxy'] = 'http://127.0.0.1:7890'
        host.validate_config(good)
        bad = json.loads(json.dumps(BASE)); bad['api']['proxy'] = 'http://192.168.1.2:7890'
        with self.assertRaises(host.SuiteError): host.validate_config(bad)

    def test_socket_timeout_follows_configured_timeout(self):
        capture = Capture()
        with self.assertRaises(Exception):
            host.api_call(BASE, {'task': 'summary', 'input': 'x'}, opener=capture)
        self.assertEqual(capture.timeout, 110)

    def test_proxy_used_for_remote_endpoint_only(self):
        seen = []
        original = urllib.request.build_opener
        def spy(*handlers):
            seen.append(next(h.proxies for h in handlers if isinstance(h, urllib.request.ProxyHandler)))
            opener = original(*handlers); opener.open = lambda *a, **k: (_ for _ in ()).throw(OSError('stop')); return opener
        urllib.request.build_opener = spy
        try:
            for base in ('https://api.example.com/v1', 'http://127.0.0.1:11434/v1'):
                config = json.loads(json.dumps(BASE)); config['api']['proxy'] = 'http://127.0.0.1:7890'; config['api']['baseURL'] = base
                with self.assertRaises(Exception): host.api_call(config, {'task': 'summary', 'input': 'x'})
        finally:
            urllib.request.build_opener = original
        self.assertEqual(seen[0], {'http': 'http://127.0.0.1:7890', 'https': 'http://127.0.0.1:7890'})
        self.assertEqual(seen[1], {})

    def test_extension_save_keeps_terminal_proxy(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp) / 'cfg'
            config = json.loads(json.dumps(BASE)); config['api']['proxy'] = 'http://127.0.0.1:7890'
            host.save_config(directory, config)
            host.save_api_configuration(directory, {'protocol': 'responses', 'baseURL': 'https://api.example.com/v1', 'model': 'm2',
                                                    'apiKey': '', 'timeoutSeconds': 90, 'maxOutputTokens': 512})
            saved = host.load_config(directory)
            self.assertEqual(saved['api']['proxy'], 'http://127.0.0.1:7890')
            self.assertEqual(saved['api']['model'], 'm2')
            self.assertEqual(saved['api']['apiKey'], 'sk-test')


if __name__ == '__main__':
    unittest.main()
