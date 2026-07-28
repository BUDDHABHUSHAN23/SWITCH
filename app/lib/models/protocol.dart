const int protocolVersion = 1;

class Envelope {
  Envelope({
    required this.id,
    required this.type,
    required this.ts,
    required this.src,
    required this.payload,
  });

  final String id;
  final String type;
  final int ts;
  final String src;
  final Map<String, dynamic> payload;

  Map<String, dynamic> toJson() => {
        'v': protocolVersion,
        'id': id,
        'type': type,
        'ts': ts,
        'src': src,
        'payload': payload,
      };

  static Envelope fromJson(Map<String, dynamic> json) => Envelope(
        id: json['id'] as String,
        type: json['type'] as String,
        ts: json['ts'] as int,
        src: json['src'] as String,
        payload: (json['payload'] as Map).cast<String, dynamic>(),
      );
}

class WorkspaceInfo {
  WorkspaceInfo({
    required this.name,
    required this.root,
    required this.git,
    required this.scripts,
  });

  final String name;
  final String root;
  final GitState? git;
  final List<Script> scripts;

  static WorkspaceInfo fromJson(Map<String, dynamic> j) => WorkspaceInfo(
        name: j['name'] as String,
        root: j['root'] as String,
        git: j['git'] == null ? null : GitState.fromJson((j['git'] as Map).cast<String, dynamic>()),
        scripts: (j['scripts'] as List)
            .cast<Map>()
            .map((m) => Script.fromJson(m.cast<String, dynamic>()))
            .toList(),
      );
}

class GitState {
  GitState({required this.branch, required this.dirty});
  final String branch;
  final int dirty;
  static GitState fromJson(Map<String, dynamic> j) =>
      GitState(branch: j['branch'] as String, dirty: j['dirty'] as int);
}

class Script {
  Script({required this.id, required this.label, required this.source});
  final String id;
  final String label;
  final String source;
  static Script fromJson(Map<String, dynamic> j) =>
      Script(id: j['id'] as String, label: j['label'] as String, source: j['source'] as String);
}

enum PromptInputKind { buttons, text, password }

PromptInputKind _kindFromString(String s) {
  switch (s) {
    case 'password':
      return PromptInputKind.password;
    case 'text':
      return PromptInputKind.text;
    default:
      return PromptInputKind.buttons;
  }
}

class PromptRequest {
  PromptRequest({
    required this.promptId,
    required this.terminalId,
    required this.prompt,
    required this.suggestions,
    required this.inputKind,
    required this.detectedAt,
  });

  final String promptId;
  final String terminalId;
  final String prompt;
  final List<String> suggestions;
  final PromptInputKind inputKind;
  final int detectedAt;

  static PromptRequest fromJson(Map<String, dynamic> j) => PromptRequest(
        promptId: j['promptId'] as String,
        terminalId: j['terminalId'] as String,
        prompt: j['prompt'] as String,
        suggestions: (j['suggestions'] as List).cast<String>(),
        inputKind: _kindFromString(j['inputKind'] as String),
        detectedAt: j['detectedAt'] as int,
      );
}

enum WorkspaceStatus { idle, running, passing, failing }

WorkspaceStatus _statusFromString(String s) {
  switch (s) {
    case 'running':
      return WorkspaceStatus.running;
    case 'passing':
      return WorkspaceStatus.passing;
    case 'failing':
      return WorkspaceStatus.failing;
    default:
      return WorkspaceStatus.idle;
  }
}

class WidgetSnapshot {
  WidgetSnapshot({
    required this.workspaceName,
    required this.status,
    required this.lastCommand,
    required this.lastExitCode,
    required this.lastEndedAt,
    required this.runningCommand,
    required this.runningSince,
    required this.updatedAt,
  });

  final String workspaceName;
  final WorkspaceStatus status;
  final String? lastCommand;
  final int? lastExitCode;
  final int? lastEndedAt;
  final String? runningCommand;
  final int? runningSince;
  final int updatedAt;

  static WidgetSnapshot fromJson(Map<String, dynamic> j) => WidgetSnapshot(
        workspaceName: j['workspaceName'] as String,
        status: _statusFromString(j['status'] as String),
        lastCommand: j['lastCommand'] as String?,
        lastExitCode: j['lastExitCode'] as int?,
        lastEndedAt: j['lastEndedAt'] as int?,
        runningCommand: j['runningCommand'] as String?,
        runningSince: j['runningSince'] as int?,
        updatedAt: j['updatedAt'] as int,
      );

  Map<String, dynamic> toJson() => {
        'workspaceName': workspaceName,
        'status': status.name,
        'lastCommand': lastCommand,
        'lastExitCode': lastExitCode,
        'lastEndedAt': lastEndedAt,
        'runningCommand': runningCommand,
        'runningSince': runningSince,
        'updatedAt': updatedAt,
      };
}

enum ActivityPhase { start, progress, end }

ActivityPhase _phaseFromString(String s) {
  switch (s) {
    case 'start':
      return ActivityPhase.start;
    case 'end':
      return ActivityPhase.end;
    default:
      return ActivityPhase.progress;
  }
}

class ActivityUpdate {
  ActivityUpdate({
    required this.activityId,
    required this.phase,
    required this.terminalId,
    required this.commandLine,
    required this.startedAt,
    required this.elapsedMs,
    this.exitCode,
  });

  final String activityId;
  final ActivityPhase phase;
  final String terminalId;
  final String commandLine;
  final int startedAt;
  final int elapsedMs;
  final int? exitCode;

  static ActivityUpdate fromJson(Map<String, dynamic> j) => ActivityUpdate(
        activityId: j['activityId'] as String,
        phase: _phaseFromString(j['phase'] as String),
        terminalId: j['terminalId'] as String,
        commandLine: j['commandLine'] as String,
        startedAt: j['startedAt'] as int,
        elapsedMs: j['elapsedMs'] as int,
        exitCode: j['exitCode'] as int?,
      );
}

class CommandRecord {
  CommandRecord({
    required this.terminalId,
    required this.commandLine,
    required this.startedAt,
    this.endedAt,
    this.exitCode,
    this.tail = const [],
  });

  final String terminalId;
  final String commandLine;
  final int startedAt;
  int? endedAt;
  int? exitCode;
  List<String> tail;

  bool get isRunning => endedAt == null;
  bool get failed => exitCode != null && exitCode != 0;
  Duration? get duration =>
      endedAt == null ? null : Duration(milliseconds: endedAt! - startedAt);
}
