import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'screens/home_screen.dart';
import 'screens/pairing_screen.dart';
import 'services/relay_client.dart';
import 'services/storage.dart';
import 'state.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final storage = await Storage.load();
  runApp(ProviderScope(
    overrides: [
      sessionProvider.overrideWith((ref) => SessionController(storage)),
    ],
    child: MobileVsApp(storage: storage),
  ));
}

class MobileVsApp extends ConsumerStatefulWidget {
  const MobileVsApp({super.key, required this.storage});
  final Storage storage;

  @override
  ConsumerState<MobileVsApp> createState() => _MobileVsAppState();
}

class _MobileVsAppState extends ConsumerState<MobileVsApp> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _bootstrap());
  }

  void _bootstrap() {
    final token = widget.storage.deviceToken;
    final url = widget.storage.relayUrl;
    if (token != null && url != null) {
      final client = RelayClient(relayUrl: url, deviceToken: token);
      ref.read(sessionProvider.notifier).bind(client);
      client.connect();
      ref.read(relayProvider.notifier).state = RelayConnection(client: client);
    }
  }

  @override
  Widget build(BuildContext context) {
    final paired = widget.storage.deviceToken != null;
    return MaterialApp(
      title: 'Mobile VS',
      theme: ThemeData(
        useMaterial3: true,
        colorSchemeSeed: Colors.indigo,
        brightness: Brightness.light,
      ),
      darkTheme: ThemeData(
        useMaterial3: true,
        colorSchemeSeed: Colors.indigo,
        brightness: Brightness.dark,
      ),
      themeMode: ThemeMode.system,
      initialRoute: paired ? '/home' : '/pair',
      routes: {
        '/pair': (_) => PairingScreen(storage: widget.storage),
        '/home': (_) => const HomeScreen(),
      },
    );
  }
}
