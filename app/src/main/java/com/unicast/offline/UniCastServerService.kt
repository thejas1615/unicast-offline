package com.unicast.offline

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat

class UniCastServerService : Service() {

    companion object {
        const val CHANNEL_ID = "unicast_offline_server"
        const val NOTIFICATION_ID = 1001
        const val PORT = 3000

        @Volatile
        var isRunning: Boolean = false
            private set
    }

    private var db: UniCastDatabase? = null
    private var server: UniCastServer? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startForeground(NOTIFICATION_ID, buildNotification())
        val database = UniCastDatabase(applicationContext)
        val srv = UniCastServer(applicationContext, database, PORT)
        srv.start()
        db = database
        server = srv
        isRunning = true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return START_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        server?.stop()
        db?.close()
        server = null
        db = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "UniCast Offline Server",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Keeps UniCast Offline running for students on local Wi-Fi"
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java)
        val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val pending = PendingIntent.getActivity(this, 0, openIntent, pendingFlags)
        val url = NetworkUtils.classroomBaseUrl(PORT)

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("UniCast Offline is running")
            .setContentText("Students on Wi-Fi can join at $url")
            .setOngoing(true)
            .setContentIntent(pending)
            .build()
    }
}
