# UniCast Offline — Android Smartboard & Tablet App

Standalone **100% offline** Android edition of UniCast for ViewSonic ViewBoards, Epson interactive displays, and Android tablets/phones (Android 7.0+ / API 24+).

## Features
- Runs completely offline over local Wi-Fi or hotspot — no Windows laptop or internet required.
- Bundles the exact UniCast web UI (QR display, lecturer dashboard, student phone join/upload).
- Native Android `PdfRenderer` renders PDF slides to 1600px PNGs offline.
- Foreground Service keeps the local server running on port `3000` during class.
- Real-time slide & request updates over local WebSockets.

## Get Your Shareable Download Link via GitHub Releases (No Android SDK Needed!)
1. Create a new GitHub repository (e.g., `unicast-offline`).
2. Push this folder to the repository (`main` branch).
3. GitHub Actions automatically compiles `UniCast-Offline-1.1.0.apk` (~2 minutes) and publishes it under **Releases → v1.1.0**.
4. Open **Releases → v1.1.0 → Edit** and drag-and-drop your Windows installer (`UniCast-Offline-Setup-1.1.0.exe`) onto the same release.
5. Share your Release link (or enable **Settings → Pages → Deploy from `main` / `/docs`** for a clean 2-button download page)!
