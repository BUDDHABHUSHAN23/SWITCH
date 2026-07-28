import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../models/protocol.dart';
import '../state.dart';
import 'prompt_sheet.dart';

class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.listen<SessionState>(sessionProvider, (prev, next) {
      final incoming = next.pendingPrompt;
      if (incoming == null) return;
      if (prev?.pendingPrompt?.promptId == incoming.promptId) return;
      showPromptSheet(context, incoming);
    });
    final session = ref.watch(sessionProvider);
    final ws = session.workspace;

    return Scaffold(
      appBar: AppBar(
        title: Text(ws?.name ?? 'Mobile VS'),
        actions: [
          IconButton(
            icon: const Icon(Icons.link_off),
            tooltip: 'Unpair',
            onPressed: () => Navigator.of(context).pushReplacementNamed('/pair'),
          ),
        ],
      ),
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (session.widget != null) _AmbientCard(snap: session.widget!),
          if (session.activity != null) _RunningBanner(activity: session.activity!),
          if (ws != null) _WorkspaceCard(ws: ws),
          if (ws != null && ws.scripts.isNotEmpty) _ScriptRow(scripts: ws.scripts, ref: ref),
          const Divider(height: 1),
          Expanded(
            child: session.recent.isEmpty
                ? const Center(child: Text('No commands yet.\nRun something in VS Code.', textAlign: TextAlign.center))
                : ListView.builder(
                    itemCount: session.recent.length,
                    itemBuilder: (context, i) => _CommandTile(rec: session.recent[i]),
                  ),
          ),
        ],
      ),
    );
  }
}

class _AmbientCard extends StatelessWidget {
  const _AmbientCard({required this.snap});
  final WidgetSnapshot snap;

  @override
  Widget build(BuildContext context) {
    final (color, icon, label) = _statusDisplay(snap.status);
    final subtitle = snap.status == WorkspaceStatus.running
        ? (snap.runningCommand ?? 'running…')
        : snap.lastCommand ?? '—';
    return Container(
      margin: const EdgeInsets.fromLTRB(12, 12, 12, 6),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(14),
        gradient: LinearGradient(
          colors: [color.withValues(alpha: 0.25), color.withValues(alpha: 0.08)],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        border: Border.all(color: color.withValues(alpha: 0.5), width: 1),
      ),
      child: Row(
        children: [
          Container(
            width: 44,
            height: 44,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: color.withValues(alpha: 0.9),
            ),
            child: Icon(icon, color: Colors.white),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(children: [
                  Text(snap.workspaceName, style: Theme.of(context).textTheme.titleSmall),
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                    decoration: BoxDecoration(
                      color: color,
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: Text(label,
                        style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w600)),
                  ),
                ]),
                const SizedBox(height: 2),
                Text(subtitle, maxLines: 1, overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall),
              ],
            ),
          ),
        ],
      ),
    );
  }

  (Color, IconData, String) _statusDisplay(WorkspaceStatus s) {
    switch (s) {
      case WorkspaceStatus.running:
        return (Colors.blueAccent, Icons.sync, 'RUNNING');
      case WorkspaceStatus.passing:
        return (Colors.green, Icons.check, 'PASSING');
      case WorkspaceStatus.failing:
        return (Colors.redAccent, Icons.close, 'FAILING');
      case WorkspaceStatus.idle:
        return (Colors.grey, Icons.pause, 'IDLE');
    }
  }
}

class _RunningBanner extends StatelessWidget {
  const _RunningBanner({required this.activity});
  final ActivityUpdate activity;

  @override
  Widget build(BuildContext context) {
    final seconds = (activity.elapsedMs / 1000).round();
    return Container(
      margin: const EdgeInsets.fromLTRB(12, 0, 12, 6),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(12),
        color: Colors.black87,
      ),
      child: Row(children: [
        const SizedBox(
          width: 18,
          height: 18,
          child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white70),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Text(activity.commandLine,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: Colors.white, fontFamily: 'monospace', fontSize: 12)),
        ),
        Text('${seconds}s', style: const TextStyle(color: Colors.white70, fontSize: 12)),
      ]),
    );
  }
}

class _WorkspaceCard extends StatelessWidget {
  const _WorkspaceCard({required this.ws});
  final WorkspaceInfo ws;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(12),
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(ws.name, style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 4),
              Text(ws.root, style: Theme.of(context).textTheme.bodySmall, overflow: TextOverflow.ellipsis),
              if (ws.git != null) ...[
                const SizedBox(height: 8),
                Row(children: [
                  const Icon(Icons.call_split, size: 16),
                  const SizedBox(width: 4),
                  Text(ws.git!.branch),
                  const SizedBox(width: 12),
                  if (ws.git!.dirty > 0) ...[
                    const Icon(Icons.edit, size: 16),
                    const SizedBox(width: 4),
                    Text('${ws.git!.dirty} dirty'),
                  ],
                ]),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _ScriptRow extends StatelessWidget {
  const _ScriptRow({required this.scripts, required this.ref});
  final List<Script> scripts;
  final WidgetRef ref;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 48,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        itemCount: scripts.length,
        separatorBuilder: (_, __) => const SizedBox(width: 8),
        itemBuilder: (context, i) {
          final s = scripts[i];
          return ActionChip(
            label: Text(s.label),
            avatar: Icon(_iconFor(s.source), size: 16),
            onPressed: () => _run(context, s),
          );
        },
      ),
    );
  }

  IconData _iconFor(String source) {
    switch (source) {
      case 'npm':
        return Icons.settings;
      case 'make':
        return Icons.hardware;
      case 'user':
        return Icons.person;
      default:
        return Icons.play_arrow;
    }
  }

  void _run(BuildContext context, Script s) {
    final relay = ref.read(relayProvider);
    if (relay == null) return;
    relay.client.send('cmd:run', {'scriptId': s.id});
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Running ${s.label}…'), duration: const Duration(seconds: 2)),
    );
  }
}

class _CommandTile extends StatelessWidget {
  const _CommandTile({required this.rec});
  final CommandRecord rec;

  @override
  Widget build(BuildContext context) {
    final subtitle = rec.isRunning
        ? 'running…'
        : '${_fmtDur(rec.duration)} · exit ${rec.exitCode ?? '?'}';
    return ExpansionTile(
      leading: Icon(
        rec.isRunning
            ? Icons.pending
            : rec.failed
                ? Icons.error_outline
                : Icons.check_circle_outline,
        color: rec.failed ? Colors.redAccent : null,
      ),
      title: Text(rec.commandLine, maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text(subtitle),
      trailing: Text(DateFormat.jm().format(DateTime.fromMillisecondsSinceEpoch(rec.startedAt))),
      children: rec.tail.isEmpty
          ? [const ListTile(dense: true, title: Text('No output captured.'))]
          : [
              Container(
                width: double.infinity,
                color: Colors.black87,
                padding: const EdgeInsets.all(12),
                child: SelectableText(
                  rec.tail.join('\n'),
                  style: const TextStyle(
                    fontFamily: 'monospace',
                    color: Colors.greenAccent,
                    fontSize: 12,
                  ),
                ),
              ),
            ],
    );
  }

  String _fmtDur(Duration? d) {
    if (d == null) return '?';
    if (d.inSeconds < 1) return '${d.inMilliseconds}ms';
    if (d.inSeconds < 60) return '${d.inSeconds}s';
    return '${d.inMinutes}m ${d.inSeconds % 60}s';
  }
}
