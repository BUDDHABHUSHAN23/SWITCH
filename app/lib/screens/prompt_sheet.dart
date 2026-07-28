import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../models/protocol.dart';
import '../state.dart';

Future<void> showPromptSheet(BuildContext context, PromptRequest req) {
  return showModalBottomSheet(
    context: context,
    isDismissible: false,
    enableDrag: false,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _PromptSheet(req: req),
  );
}

class _PromptSheet extends ConsumerStatefulWidget {
  const _PromptSheet({required this.req});
  final PromptRequest req;

  @override
  ConsumerState<_PromptSheet> createState() => _PromptSheetState();
}

class _PromptSheetState extends ConsumerState<_PromptSheet> {
  final _ctl = TextEditingController();
  bool _sending = false;

  @override
  Widget build(BuildContext context) {
    final req = widget.req;
    return Container(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 16,
        bottom: MediaQuery.of(context).viewInsets.bottom + 24,
      ),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surface,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(20)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(children: [
            const Icon(Icons.chat_bubble_outline, size: 20),
            const SizedBox(width: 8),
            Text('Terminal needs input',
                style: Theme.of(context).textTheme.titleMedium),
          ]),
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: Colors.black87,
              borderRadius: BorderRadius.circular(8),
            ),
            child: Text(
              req.prompt,
              style: const TextStyle(
                fontFamily: 'monospace',
                color: Colors.greenAccent,
                fontSize: 13,
              ),
            ),
          ),
          const SizedBox(height: 20),
          if (req.inputKind == PromptInputKind.buttons)
            _buttonRow(req.suggestions)
          else
            _textInput(req.inputKind == PromptInputKind.password),
          const SizedBox(height: 12),
          TextButton(
            onPressed: _sending ? null : () => _send(''),
            child: const Text('Send empty (Enter)'),
          ),
        ],
      ),
    );
  }

  Widget _buttonRow(List<String> suggestions) {
    return Row(
      children: [
        for (final s in suggestions)
          Expanded(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 4),
              child: FilledButton(
                onPressed: _sending ? null : () => _send(s),
                style: FilledButton.styleFrom(
                  padding: const EdgeInsets.symmetric(vertical: 16),
                  backgroundColor: s.toLowerCase().startsWith('y')
                      ? Colors.green
                      : Colors.redAccent,
                ),
                child: Text(s.toUpperCase(),
                    style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
              ),
            ),
          ),
      ],
    );
  }

  Widget _textInput(bool obscure) {
    return Row(
      children: [
        Expanded(
          child: TextField(
            controller: _ctl,
            obscureText: obscure,
            autofocus: true,
            decoration: InputDecoration(
              hintText: obscure ? 'Enter password' : 'Enter response',
              border: const OutlineInputBorder(),
            ),
            onSubmitted: (_) => _send(_ctl.text),
          ),
        ),
        const SizedBox(width: 8),
        FilledButton(
          onPressed: _sending ? null : () => _send(_ctl.text),
          child: const Text('Send'),
        ),
      ],
    );
  }

  Future<void> _send(String answer) async {
    setState(() => _sending = true);
    final relay = ref.read(relayProvider);
    relay?.client.send('prompt:response', {
      'promptId': widget.req.promptId,
      'terminalId': widget.req.terminalId,
      'answer': answer,
    });
    if (mounted) Navigator.of(context).pop();
  }
}
