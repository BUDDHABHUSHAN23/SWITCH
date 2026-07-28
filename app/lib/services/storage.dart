import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

class Storage {
  Storage(this._prefs);
  final SharedPreferences _prefs;

  static Future<Storage> load() async => Storage(await SharedPreferences.getInstance());

  static const _tokenKey = 'deviceToken';
  static const _relayKey = 'relayUrl';
  static const _fingerprintKey = 'fingerprint';
  static const _widgetKey = 'widgetSnapshot';

  String? get deviceToken => _prefs.getString(_tokenKey);
  Future<void> setDeviceToken(String token) => _prefs.setString(_tokenKey, token);
  Future<void> clearDeviceToken() => _prefs.remove(_tokenKey);

  String? get relayUrl => _prefs.getString(_relayKey);
  Future<void> setRelayUrl(String url) => _prefs.setString(_relayKey, url);

  String? get fingerprint => _prefs.getString(_fingerprintKey);
  Future<void> setFingerprint(String fp) => _prefs.setString(_fingerprintKey, fp);

  Map<String, dynamic>? get widgetSnapshot {
    final raw = _prefs.getString(_widgetKey);
    if (raw == null) return null;
    return jsonDecode(raw) as Map<String, dynamic>;
  }

  Future<void> setWidgetSnapshot(Map<String, dynamic> snapshot) =>
      _prefs.setString(_widgetKey, jsonEncode(snapshot));
}
