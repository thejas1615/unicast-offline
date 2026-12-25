package com.unicast.offline

import android.graphics.Bitmap
import android.graphics.Color
import android.util.Base64
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import java.io.ByteArrayOutputStream
import java.net.Inet4Address
import java.net.NetworkInterface

object NetworkUtils {
    private val ignoredNames = Regex(
        "tailscale|vethernet|vmware|virtualbox|hyper-v|loopback|bluetooth|wsl|docker|zerotier|tun|tap|rmnet|ccmni|p2p|dummy",
        RegexOption.IGNORE_CASE
    )
    private val wifiName = Regex("wlan|wi-?fi|wireless|ap\\d", RegexOption.IGNORE_CASE)
    private val ethernetName = Regex("eth\\d|ethernet|lan", RegexOption.IGNORE_CASE)

    fun findLocalIpv4(): String? {
        data class Candidate(val name: String, val ip: String, val score: Int)
        val candidates = mutableListOf<Candidate>()

        try {
            val interfaces = NetworkInterface.getNetworkInterfaces() ?: return null
            for (iface in interfaces.toList()) {
                if (!iface.isUp || iface.isLoopback || ignoredNames.containsMatchIn(iface.name)) continue
                for (addr in iface.inetAddresses.toList()) {
                    if (addr !is Inet4Address || addr.isLoopbackAddress) continue
                    val ip = addr.hostAddress ?: continue
                    if (ip.startsWith("169.254.") || ip.startsWith("127.")) continue

                    var score = when {
                        wifiName.containsMatchIn(iface.name) -> 0
                        ethernetName.containsMatchIn(iface.name) -> 10
                        else -> 20
                    }
                    score += when {
                        ip.startsWith("192.168.") -> 0
                        ip.startsWith("10.") -> 1
                        Regex("^172\\.(1[6-9]|2\\d|3[01])\\.").containsMatchIn(ip) -> 2
                        else -> 5
                    }
                    candidates.add(Candidate(iface.name, ip, score))
                }
            }
        } catch (_: Exception) {
            return null
        }

        return candidates.minByOrNull { it.score }?.ip
    }

    fun classroomBaseUrl(port: Int = 3000): String {
        val ip = findLocalIpv4() ?: "127.0.0.1"
        return "http://$ip:$port"
    }

    fun generateQrDataUrl(text: String, size: Int = 512): String {
        val hints = mapOf(
            EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M,
            EncodeHintType.MARGIN to 1
        )
        val matrix = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, size, size, hints)
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val darkColor = Color.rgb(15, 23, 42) // #0F172A
        for (x in 0 until size) {
            for (y in 0 until size) {
                bitmap.setPixel(x, y, if (matrix.get(x, y)) darkColor else Color.WHITE)
            }
        }
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
        bitmap.recycle()
        val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        return "data:image/png;base64,$b64"
    }
}
