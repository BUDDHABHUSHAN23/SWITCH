import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'models/protocol.dart';
import 'services/relay_client.dart';
import 'services/storage.dart';

final storageProvider = FutureProvider<Storage>((ref) => Storage.load());

class RelayConnection {
  RelayConnection({required this.client});
  final RelayClient client;
}

final relayProvider = StateProvider<RelayConnection?>((ref) => null);

class SessionState {
  SessionState({
    this.workspace,
    this.recent = const [],
    this.widget,
    this.activity,
    this.pendingPrompt,
  });
  final WorkspaceInfo? workspace;
  final List<CommandRecord> recent;
  final WidgetSnapshot? widget;
  final ActivityUpdate? activity;
  final PromptRequest? pendingPrompt;

  SessionState copyWith({
    WorkspaceInfo? workspace,
    List<CommandRecord>? recent,
    WidgetSnapshot? widget,
    ActivityUpdate? activity,
    PromptRequest? pendingPrompt,
    bool clearActivity = false,
    bool clearPrompt = false,
  }) =>
      SessionState(
        workspace: workspace ?? this.workspace,
        recent: recent ?? this.recent,
        widget: widget ?? this.widget,
        activity: clearActivity ? null : (activity ?? this.activity),
        pendingPrompt: clearPrompt ? null : (pendingPrompt ?? this.pendingPrompt),
      );
}

class SessionController extends StateNotifier<SessionState> {
  SessionController(this._storage) : super(SessionState()) {
    final cached = _storage.widgetSnapshot;
    if (cached != null) {
      state = state.copyWith(widget: WidgetSnapshot.fromJson(cached));
    }
  }

  final Storage _storage;
  StreamSubscription<Envelope>? _sub;

  void bind(RelayClient client) {
    _sub?.cancel();
    _sub = client.messages.listen(_onMessage);
  }

  Future<void> disposeAsync() async {
    await _sub?.cancel();
  }

  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }

  void _onMessage(Envelope env) {
    switch (env.type) {
      case 'workspace:info':
        state = state.copyWith(workspace: WorkspaceInfo.fromJson(env.payload));
        break;
      case 'cmd:start':
        final rec = CommandRecord(
          terminalId: env.payload['terminalId'] as String,
          commandLine: env.payload['commandLine'] as String,
          startedAt: env.payload['startedAt'] as int,
        );
        state = state.copyWith(recent: [rec, ...state.recent].take(50).toList());
        break;
      case 'cmd:end':
        final tid = env.payload['terminalId'] as String;
        final updated = state.recent.map((r) {
          if (r.isRunning && r.terminalId == tid) {
            r.endedAt = env.payload['endedAt'] as int;
            r.exitCode = env.payload['exitCode'] as int?;
          }
          return r;
        }).toList();
        final clearPrompt = state.pendingPrompt?.terminalId == tid;
        state = state.copyWith(recent: updated, clearPrompt: clearPrompt);
        break;
      case 'cmd:tail':
        final tid = env.payload['terminalId'] as String;
        final lines = (env.payload['lines'] as List).cast<String>();
        final updated = state.recent.map((r) {
          if (r.terminalId == tid && r.tail.isEmpty) r.tail = lines;
          return r;
        }).toList();
        state = state.copyWith(recent: updated);
        break;
      case 'widget:snapshot':
        final snap = WidgetSnapshot.fromJson(env.payload);
        state = state.copyWith(widget: snap);
        unawaited(_storage.setWidgetSnapshot(snap.toJson()));
        break;
      case 'activity:update':
        final a = ActivityUpdate.fromJson(env.payload);
        if (a.phase == ActivityPhase.end) {
          state = state.copyWith(clearActivity: true);
        } else {
          state = state.copyWith(activity: a);
        }
        break;
      case 'prompt:detected':
        state = state.copyWith(pendingPrompt: PromptRequest.fromJson(env.payload));
        break;
    }
  }
}

final sessionProvider =
    StateNotifierProvider<SessionController, SessionState>(
        (ref) => throw UnimplementedError('override sessionProvider with a Storage'));
