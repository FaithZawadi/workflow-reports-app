import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';
import 'package:permission_handler/permission_handler.dart';
import '../session.dart';
import '../theme.dart';

// In-app clocking station. Loads the web clocking station (/clock) inside a
// WebView so it reuses the exact same face-recognition engine and clocking
// logic as the browser — nothing is re-implemented natively (which would make
// face descriptors incompatible).
//
// Auth bridge: the app signs in with a Bearer token, but the station
// authenticates by the session cookie. The token IS a valid session JWT, so we
// set it as the `qsl_session` cookie for the station's origin before loading.
//
// The station needs the camera (face check) and GPS (mandatory location), so we
// request those OS permissions and grant the WebView's in-page requests.
class ClockScreen extends StatefulWidget {
  const ClockScreen({super.key});
  @override
  State<ClockScreen> createState() => _ClockScreenState();
}

class _ClockScreenState extends State<ClockScreen> {
  WebViewController? _controller;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    // 1) OS permissions the WebView will need (camera for the face check,
    //    location for the mandatory GPS fix). We proceed either way — the
    //    station itself shows a clear message if location is missing.
    try {
      await [Permission.camera, Permission.locationWhenInUse].request();
    } catch (_) {}

    final s = context.read<Session>();
    final base = s.baseUrl;
    final token = s.api.token;
    final host = Uri.parse(base).host;

    // 2) Bridge auth — set the token as the station's session cookie.
    try {
      if (token != null && token.isNotEmpty) {
        await WebViewCookieManager().setCookie(
          WebViewCookie(name: 'qsl_session', value: token, domain: host, path: '/'),
        );
      }
    } catch (_) {}

    // 3) Build the controller.
    final controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(kCoal)
      ..setNavigationDelegate(NavigationDelegate(
        onPageStarted: (_) { if (mounted) setState(() { _loading = true; _error = null; }); },
        onPageFinished: (_) { if (mounted) setState(() => _loading = false); },
        onWebResourceError: (e) {
          // Ignore sub-resource errors; only surface a main-frame failure.
          if (e.isForMainFrame == true && mounted) setState(() { _error = e.description; _loading = false; });
        },
      ));

    // 4) Android: grant the in-page camera/mic and geolocation prompts, and allow
    //    the camera stream to start without a user gesture.
    final platform = controller.platform;
    if (platform is AndroidWebViewController) {
      await platform.setMediaPlaybackRequiresUserGesture(false);
      platform.setOnPlatformPermissionRequest((request) {
        request.grant();
      });
      platform.setGeolocationPermissionsPromptCallbacks(
        onShowPrompt: (request) async =>
            GeolocationPermissionsResponse(allow: true, retain: true),
      );
    }

    await controller.loadRequest(Uri.parse('$base/clock'));
    if (mounted) setState(() => _controller = controller);
  }

  void _reload() {
    setState(() { _error = null; _loading = true; });
    _controller?.loadRequest(Uri.parse('${context.read<Session>().baseUrl}/clock'));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: kCoal,
      appBar: AppBar(
        backgroundColor: kCoal,
        foregroundColor: Colors.white,
        title: const Text('Clocking station', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(onPressed: _reload, icon: const Icon(Icons.refresh), tooltip: 'Reload'),
        ],
      ),
      body: SafeArea(
        child: Stack(
          children: [
            if (_controller != null && _error == null)
              WebViewWidget(controller: _controller!),
            if (_error != null)
              Center(
                child: Padding(
                  padding: const EdgeInsets.all(28),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.wifi_off, color: Colors.white54, size: 44),
                      const SizedBox(height: 14),
                      const Text('Could not open the clocking station',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w700)),
                      const SizedBox(height: 6),
                      Text(_error!,
                          textAlign: TextAlign.center,
                          style: const TextStyle(color: Colors.white60, fontSize: 12.5)),
                      const SizedBox(height: 18),
                      ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(backgroundColor: kGold, foregroundColor: kCoal),
                        onPressed: _reload,
                        icon: const Icon(Icons.refresh),
                        label: const Text('Try again'),
                      ),
                    ],
                  ),
                ),
              ),
            if (_loading && _error == null)
              const Center(child: CircularProgressIndicator(color: kGold)),
          ],
        ),
      ),
    );
  }
}
