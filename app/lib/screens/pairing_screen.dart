import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../services/pairing_api.dart';
import '../services/relay_client.dart';
import '../services/storage.dart';
import '../state.dart';

class PairingScreen extends ConsumerStatefulWidget {
  const PairingScreen({super.key, required this.storage});
  final Storage storage;

  @override
  ConsumerState<PairingScreen> createState() => _PairingScreenState();
}

class _PairingScreenState extends ConsumerState<PairingScreen> {
  final _relayCtl = TextEditingController(text: 'ws://10.0.2.2:8787');
  final _codeCtl = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Pair with VS Code')),
      body: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TextField(
              controller: _relayCtl,
              decoration: const InputDecoration(labelText: 'Relay URL'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _codeCtl,
              keyboardType: TextInputType.number,
              maxLength: 6,
              decoration: const InputDecoration(labelText: '6-digit pairing code'),
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(_error!, style: const TextStyle(color: Colors.redAccent)),
              ),
            const SizedBox(height: 16),
            FilledButton(
              onPressed: _busy ? null : _pair,
              child: _busy
                  ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Text('Pair'),
            ),
            const SizedBox(height: 24),
            OutlinedButton.icon(
              onPressed: _busy ? null : _scanQr,
              icon: const Icon(Icons.qr_code_scanner),
              label: const Text('Scan QR from VS Code'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _pair() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final relay = _relayCtl.text.trim();
      final api = PairingApi(_wsToHttp(relay));
      final result = await api.complete(code: _codeCtl.text.trim(), label: 'phone');
      await widget.storage.setRelayUrl(relay);
      await widget.storage.setDeviceToken(result.deviceToken);
      await widget.storage.setFingerprint(result.fingerprint);
      final client = RelayClient(relayUrl: relay, deviceToken: result.deviceToken);
      ref.read(sessionProvider.notifier).bind(client);
      client.connect();
      ref.read(relayProvider.notifier).state = RelayConnection(client: client);
      if (mounted) Navigator.of(context).pushReplacementNamed('/home');
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _scanQr() async {
    final code = await Navigator.of(context).push<String>(
      MaterialPageRoute(builder: (_) => const _QrScanScreen()),
    );
    if (code != null) {
      _codeCtl.text = code;
      await _pair();
    }
  }

  String _wsToHttp(String url) =>
      url.replaceFirst(RegExp(r'^wss:'), 'https:').replaceFirst(RegExp(r'^ws:'), 'http:');
}

class _QrScanScreen extends StatelessWidget {
  const _QrScanScreen();

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Scan code')),
      body: MobileScanner(
        onDetect: (capture) {
          final raw = capture.barcodes.firstOrNull?.rawValue;
          if (raw == null) return;
          final uri = Uri.tryParse(raw);
          final code = uri?.queryParameters['code'];
          if (code != null) Navigator.of(context).pop(code);
        },
      ),
    );
  }
}
