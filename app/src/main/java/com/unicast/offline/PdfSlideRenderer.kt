package com.unicast.offline

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class PdfSlideRenderer(private val cacheDir: File) {
    private val targetWidth = 1600
    private val lock = Any()

    init {
        cacheDir.mkdirs()
    }

    fun countPages(pdfFile: File): Int = synchronized(lock) {
        ParcelFileDescriptor.open(pdfFile, ParcelFileDescriptor.MODE_READ_ONLY).use { pfd ->
            PdfRenderer(pfd).use { renderer ->
                renderer.pageCount.coerceAtLeast(1)
            }
        }
    }

    fun renderPagePng(pdfFile: File, pageNumber1Based: Int, cacheKey: String): ByteArray = synchronized(lock) {
        val cacheFile = File(cacheDir, "$cacheKey-p$pageNumber1Based.png")
        if (cacheFile.exists() && cacheFile.length() > 0L) {
            return cacheFile.readBytes()
        }

        ParcelFileDescriptor.open(pdfFile, ParcelFileDescriptor.MODE_READ_ONLY).use { pfd ->
            PdfRenderer(pfd).use { renderer ->
                val index = pageNumber1Based - 1
                if (index < 0 || index >= renderer.pageCount) {
                    throw IllegalArgumentException("That slide is outside this presentation.")
                }
                renderer.openPage(index).use { page ->
                    val scale = min(4f, max(1f, targetWidth.toFloat() / page.width.coerceAtLeast(1)))
                    val width = (page.width * scale).roundToInt().coerceAtLeast(1)
                    val height = (page.height * scale).roundToInt().coerceAtLeast(1)

                    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                    try {
                        val canvas = Canvas(bitmap)
                        canvas.drawColor(Color.WHITE)
                        page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)

                        val out = ByteArrayOutputStream()
                        bitmap.compress(Bitmap.CompressFormat.PNG, 95, out)
                        val bytes = out.toByteArray()
                        try {
                            cacheDir.mkdirs()
                            cacheFile.writeBytes(bytes)
                        } catch (_: Exception) {
                        }
                        bytes
                    } finally {
                        bitmap.recycle()
                    }
                }
            }
        }
    }

    fun renderThumbnailPng(pdfFile: File, cacheKey: String, pageNumber1Based: Int = 1): ByteArray = synchronized(lock) {
        val safePage = pageNumber1Based.coerceAtLeast(1)
        val cacheFile = File(cacheDir, "thumb-$cacheKey-p$safePage.png")
        if (cacheFile.exists() && cacheFile.length() > 0L) {
            return cacheFile.readBytes()
        }

        ParcelFileDescriptor.open(pdfFile, ParcelFileDescriptor.MODE_READ_ONLY).use { pfd ->
            PdfRenderer(pfd).use { renderer ->
                val index = safePage - 1
                if (renderer.pageCount <= 0 || index < 0 || index >= renderer.pageCount) {
                    throw IllegalArgumentException("That page is outside this PDF document.")
                }
                renderer.openPage(index).use { page ->
                    val scale = min(2.5f, max(0.5f, 640f / page.width.coerceAtLeast(1)))
                    val width = (page.width * scale).roundToInt().coerceAtLeast(1)
                    val height = (page.height * scale).roundToInt().coerceAtLeast(1)

                    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                    try {
                        val canvas = Canvas(bitmap)
                        canvas.drawColor(Color.WHITE)
                        page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)

                        val out = ByteArrayOutputStream()
                        bitmap.compress(Bitmap.CompressFormat.PNG, 90, out)
                        val bytes = out.toByteArray()
                        try {
                            cacheDir.mkdirs()
                            cacheFile.writeBytes(bytes)
                        } catch (_: Exception) {
                        }
                        bytes
                    } finally {
                        bitmap.recycle()
                    }
                }
            }
        }
    }

    fun clearSlideImages(cacheKey: String? = null) = synchronized(lock) {
        val files = cacheDir.listFiles() ?: return
        for (f in files) {
            if (cacheKey == null || f.name.startsWith("$cacheKey-p") || f.name.startsWith("thumb-$cacheKey-")) {
                f.delete()
            }
        }
    }
}
