import 'dart:convert';

import 'package:http/http.dart' as http;

class PairingApi {
  PairingApi(this.baseUrl);
  final String baseUrl;

  Future<PairResult> complete({
    required String code,
    required String label,
  }) async {
    final res = await http.post(
      Uri.parse('$baseUrl/pair/complete'),
      headers: {'content-type': 'application/json'},
      body: jsonEncode({'code': code, 'label': label}),
    );
    if (res.statusCode != 200) {
      throw PairingException(_extractError(res.body));
    }
    final json = jsonDecode(res.body) as Map<String, dynamic>;
    return PairResult(
      deviceToken: json['deviceToken'] as String,
      fingerprint: json['fingerprint'] as String,
    );
  }

  Future<void> registerPush({
    required String deviceToken,
    required String fcmToken,
    required String platform,
  }) async {
    await http.post(
      Uri.parse('$baseUrl/push/register'),
      headers: {'content-type': 'application/json'},
      body: jsonEncode({
        'deviceToken': deviceToken,
        'fcmToken': fcmToken,
        'platform': platform,
      }),
    );
  }

  String _extractError(String body) {
    try {
      final j = jsonDecode(body) as Map<String, dynamic>;
      return j['error']?.toString() ?? body;
    } catch (_) {
      return body;
    }
  }
}

class PairResult {
  PairResult({required this.deviceToken, required this.fingerprint});
  final String deviceToken;
  final String fingerprint;
}

class PairingException implements Exception {
  PairingException(this.code);
  final String code;
  @override
  String toString() => code;
}
