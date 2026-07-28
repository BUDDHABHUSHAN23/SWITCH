import 'dart:async';
import 'dart:convert';

import 'package:ulid/ulid.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

import '../models/protocol.dart';

enum RelayState { disconnected, connecting, connected }

class RelayClient {
  RelayClient({required this.relayUrl, required this.deviceToken});

  final String relayUrl;
  final String deviceToken;

  WebSocketChannel? _channel;
  Timer? _retry;
  int _retryDelayMs = 1000;
  bool _disposed = false;

  final _state = StreamController<RelayState>.broadcast();
  final _messages = StreamController<Envelope>.broadcast();

  Stream<RelayState> get state => _state.stream;
  Stream<Envelope> get messages => _messages.stream;

  void connect() {
    if (_disposed) return;
    _state.add(RelayState.connecting);
    final channel = WebSocketChannel.connect(Uri.parse(relayUrl));
    _channel = channel;

    channel.stream.listen(
      (data) {
        try {
          final json = jsonDecode(data as String) as Map<String, dynamic>;
          if (json['v'] != protocolVersion) return;
          _messages.add(Envelope.fromJson(json));
        } catch (_) {}
      },
      onDone: () {
        _state.add(RelayState.disconnected);
        _scheduleReconnect();
      },
      onError: (_) {
        _state.add(RelayState.disconnected);
        _scheduleReconnect();
      },
      cancelOnError: true,
    );

    send('hello', {
      'deviceToken': deviceToken,
      'clientVersion': 'app@0.1.0',
    });
    _state.add(RelayState.connected);
    _retryDelayMs = 1000;
  }

  void send(String type, Map<String, dynamic> payload) {
    final env = Envelope(
      id: Ulid().toString(),
      type: type,
      ts: DateTime.now().millisecondsSinceEpoch,
      src: 'app',
      payload: payload,
    );
    _channel?.sink.add(jsonEncode(env.toJson()));
  }

  Future<void> dispose() async {
    _disposed = true;
    _retry?.cancel();
    await _channel?.sink.close();
    await _state.close();
    await _messages.close();
  }

  void _scheduleReconnect() {
    if (_disposed) return;
    final delay = _retryDelayMs.clamp(1000, 30000);
    _retry = Timer(Duration(milliseconds: delay), connect);
    _retryDelayMs *= 2;
  }
}
