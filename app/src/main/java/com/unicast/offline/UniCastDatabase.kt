package com.unicast.offline

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import org.mindrot.jbcrypt.BCrypt
import java.io.File
import java.security.MessageDigest
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

class ApiException(val statusCode: Int, message: String) : Exception(message)

class UniCastDatabase(context: Context) : SQLiteOpenHelper(context, "unicast.sqlite", null, 1) {

    private val random = SecureRandom()

    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.setForeignKeyConstraintsEnabled(true)
        db.enableWriteAheadLogging()
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("""
            CREATE TABLE IF NOT EXISTS lecturer_accounts (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              username TEXT NOT NULL UNIQUE,
              password_hash TEXT NOT NULL,
              created_at TEXT NOT NULL
            )
        """)
        db.execSQL("""
            CREATE TABLE IF NOT EXISTS lecturer_sessions (
              token_hash TEXT PRIMARY KEY,
              lecturer_id INTEGER NOT NULL REFERENCES lecturer_accounts(id) ON DELETE CASCADE,
              expires_at INTEGER NOT NULL,
              created_at TEXT NOT NULL
            )
        """)
        db.execSQL("CREATE INDEX IF NOT EXISTS lecturer_sessions_expiry_idx ON lecturer_sessions(expires_at)")

        db.execSQL("""
            CREATE TABLE IF NOT EXISTS classroom_sessions (
              id TEXT PRIMARY KEY,
              join_token TEXT NOT NULL UNIQUE,
              status TEXT NOT NULL CHECK (status IN ('active', 'ended')),
              started_at TEXT NOT NULL,
              ended_at TEXT
            )
        """)
        db.execSQL("""
            CREATE TABLE IF NOT EXISTS session_students (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              session_id TEXT NOT NULL REFERENCES classroom_sessions(id) ON DELETE CASCADE,
              student_hash TEXT NOT NULL,
              name TEXT NOT NULL,
              device_type TEXT NOT NULL CHECK (device_type IN ('phone', 'laptop')),
              joined_at TEXT NOT NULL,
              UNIQUE (session_id, student_hash)
            )
        """)
        db.execSQL("CREATE INDEX IF NOT EXISTS session_students_session_idx ON session_students(session_id)")

        db.execSQL("""
            CREATE TABLE IF NOT EXISTS uploaded_files (
              id TEXT PRIMARY KEY,
              session_id TEXT NOT NULL REFERENCES classroom_sessions(id) ON DELETE CASCADE,
              student_id INTEGER NOT NULL REFERENCES session_students(id) ON DELETE CASCADE,
              original_name TEXT NOT NULL,
              stored_name TEXT NOT NULL UNIQUE,
              extension TEXT NOT NULL,
              mime_type TEXT NOT NULL,
              size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
              created_at TEXT NOT NULL
            )
        """)
        db.execSQL("CREATE INDEX IF NOT EXISTS uploaded_files_student_idx ON uploaded_files(session_id, student_id, created_at)")

        db.execSQL("""
            CREATE TABLE IF NOT EXISTS presentation_requests (
              id TEXT PRIMARY KEY,
              session_id TEXT NOT NULL REFERENCES classroom_sessions(id) ON DELETE CASCADE,
              student_id INTEGER NOT NULL REFERENCES session_students(id) ON DELETE CASCADE,
              file_id TEXT NOT NULL REFERENCES uploaded_files(id) ON DELETE CASCADE,
              status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'rejected')),
              presentation_status TEXT CHECK (presentation_status IN ('queued', 'live', 'completed')),
              accepted_at TEXT,
              slide_count INTEGER CHECK (slide_count IS NULL OR slide_count > 0),
              current_slide INTEGER CHECK (current_slide IS NULL OR current_slide >= 0),
              started_at TEXT,
              completed_at TEXT,
              display_stored_name TEXT,
              display_extension TEXT,
              display_mime_type TEXT,
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            )
        """)
        db.execSQL("CREATE INDEX IF NOT EXISTS presentation_requests_session_idx ON presentation_requests(session_id, status, created_at)")
        db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS one_pending_request_per_student_idx ON presentation_requests(student_id) WHERE status = 'pending'")
        db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS one_live_presentation_per_session_idx ON presentation_requests(session_id) WHERE presentation_status = 'live'")
        db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS one_active_classroom_session_idx ON classroom_sessions(status) WHERE status = 'active'")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {}

    private fun nowIso(): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone("UTC")
        return sdf.format(Date())
    }

    private fun randomToken(bytes: Int = 24): String {
        val buf = ByteArray(bytes)
        random.nextBytes(buf)
        return Base64.encodeToString(buf, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    }

    private fun sha256Hex(value: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    // --- Lecturer Auth ---

    @Synchronized
    fun hasLecturerAccount(): Boolean {
        readableDatabase.rawQuery("SELECT 1 FROM lecturer_accounts LIMIT 1", null).use { c ->
            return c.moveToFirst()
        }
    }

    @Synchronized
    fun createLecturerAccount(username: String, password: String) {
        val clean = username.trim()
        if (clean.isEmpty() || clean.length > 120) {
            throw ApiException(400, "Enter a username or college email between 1 and 120 characters.")
        }
        val pwBytes = password.toByteArray(Charsets.UTF_8)
        if (password.length < 12 || pwBytes.size > 72) {
            throw ApiException(400, "Password must be at least 12 characters and no more than 72 bytes.")
        }
        val hash = BCrypt.hashpw(password, BCrypt.gensalt(10))
        val cv = ContentValues().apply {
            put("username", clean)
            put("password_hash", hash)
            put("created_at", nowIso())
        }
        writableDatabase.insertOrThrow("lecturer_accounts", null, cv)
    }

    @Synchronized
    fun verifyLecturer(username: String, password: String): JSONObject? {
        readableDatabase.rawQuery(
            "SELECT id, username, password_hash FROM lecturer_accounts WHERE lower(username) = lower(?) LIMIT 1",
            arrayOf(username.trim())
        ).use { c ->
            if (!c.moveToFirst()) return null
            val id = c.getLong(0)
            val user = c.getString(1)
            val hash = c.getString(2)
            val ok = try { BCrypt.checkpw(password, hash) } catch (_: Exception) { false }
            if (!ok) return null
            return JSONObject().put("id", id).put("username", user)
        }
    }

    @Synchronized
    fun createLecturerSession(lecturerId: Long, ttlMs: Long = 12L * 60 * 60 * 1000): String {
        writableDatabase.delete("lecturer_sessions", "expires_at <= ?", arrayOf(System.currentTimeMillis().toString()))
        val token = randomToken(32)
        val cv = ContentValues().apply {
            put("token_hash", sha256Hex(token))
            put("lecturer_id", lecturerId)
            put("expires_at", System.currentTimeMillis() + ttlMs)
            put("created_at", nowIso())
        }
        writableDatabase.insertOrThrow("lecturer_sessions", null, cv)
        return token
    }

    @Synchronized
    fun getLecturerBySessionToken(token: String?): JSONObject? {
        if (token.isNullOrBlank()) return null
        val hash = sha256Hex(token)
        readableDatabase.rawQuery(
            """
            SELECT a.id, a.username
            FROM lecturer_sessions s
            JOIN lecturer_accounts a ON a.id = s.lecturer_id
            WHERE s.token_hash = ? AND s.expires_at > ?
            LIMIT 1
            """,
            arrayOf(hash, System.currentTimeMillis().toString())
        ).use { c ->
            if (!c.moveToFirst()) return null
            return JSONObject().put("id", c.getLong(0)).put("username", c.getString(1))
        }
    }

    @Synchronized
    fun deleteLecturerSession(token: String?) {
        if (token.isNullOrBlank()) return
        writableDatabase.delete("lecturer_sessions", "token_hash = ?", arrayOf(sha256Hex(token)))
    }

    // --- Classroom Sessions ---

    data class SessionRow(val id: String, val joinToken: String, val startedAt: String)

    @Synchronized
    fun getActiveSession(): SessionRow? {
        readableDatabase.rawQuery(
            "SELECT id, join_token, started_at FROM classroom_sessions WHERE status = 'active' LIMIT 1",
            null
        ).use { c ->
            if (!c.moveToFirst()) return null
            return SessionRow(c.getString(0), c.getString(1), c.getString(2))
        }
    }

    @Synchronized
    fun findSessionByJoinToken(joinToken: String): SessionRow? {
        readableDatabase.rawQuery(
            "SELECT id, join_token, started_at FROM classroom_sessions WHERE join_token = ? AND status = 'active' LIMIT 1",
            arrayOf(joinToken)
        ).use { c ->
            if (!c.moveToFirst()) return null
            return SessionRow(c.getString(0), c.getString(1), c.getString(2))
        }
    }

    @Synchronized
    fun startSession(): SessionRow? {
        if (getActiveSession() != null) return null
        val id = UUID.randomUUID().toString()
        val token = randomToken(24)
        val startedAt = nowIso()
        val cv = ContentValues().apply {
            put("id", id)
            put("join_token", token)
            put("status", "active")
            put("started_at", startedAt)
        }
        return try {
            writableDatabase.insertOrThrow("classroom_sessions", null, cv)
            SessionRow(id, token, startedAt)
        } catch (_: Exception) {
            null
        }
    }

    @Synchronized
    fun endSession(): Boolean {
        val cv = ContentValues().apply {
            put("status", "ended")
            put("ended_at", nowIso())
        }
        return writableDatabase.update("classroom_sessions", cv, "status = 'active'", null) > 0
    }

    // --- Students ---

    data class StudentRow(val id: Long, val name: String, val deviceType: String, val joinedAt: String)

    @Synchronized
    fun getStudentForSession(joinToken: String, studentCookie: String?): StudentRow? {
        if (studentCookie.isNullOrBlank()) return null
        val session = findSessionByJoinToken(joinToken) ?: return null
        val hash = sha256Hex(studentCookie)
        readableDatabase.rawQuery(
            "SELECT id, name, device_type, joined_at FROM session_students WHERE session_id = ? AND student_hash = ? LIMIT 1",
            arrayOf(session.id, hash)
        ).use { c ->
            if (!c.moveToFirst()) return null
            return StudentRow(c.getLong(0), c.getString(1), c.getString(2), c.getString(3))
        }
    }

    @Synchronized
    fun joinSession(joinToken: String, existingCookie: String?, name: String, deviceType: String): Pair<String, JSONObject>? {
        val session = findSessionByJoinToken(joinToken) ?: return null
        val token = if (!existingCookie.isNullOrBlank()) existingCookie else randomToken(24)
        val hash = sha256Hex(token)
        val cleanName = name.trim()
        val now = nowIso()

        val existing = getStudentForSession(joinToken, token)
        val studentObj = if (existing != null) {
            val cv = ContentValues().apply {
                put("name", cleanName)
                put("device_type", deviceType)
            }
            writableDatabase.update("session_students", cv, "id = ?", arrayOf(existing.id.toString()))
            JSONObject()
                .put("id", existing.id)
                .put("name", cleanName)
                .put("deviceType", deviceType)
                .put("joinedAt", existing.joinedAt)
        } else {
            val cv = ContentValues().apply {
                put("session_id", session.id)
                put("student_hash", hash)
                put("name", cleanName)
                put("device_type", deviceType)
                put("joined_at", now)
            }
            val id = writableDatabase.insertOrThrow("session_students", null, cv)
            JSONObject()
                .put("id", id)
                .put("name", cleanName)
                .put("deviceType", deviceType)
                .put("joinedAt", now)
        }

        val result = JSONObject()
            .put("valid", true)
            .put("session", JSONObject().put("id", session.id).put("startedAt", session.startedAt).put("mode", "offline"))
            .put("student", studentObj)
        return token to result
    }

    // --- Files & Presentation Requests ---

    @Synchronized
    fun getFilesForStudent(sessionId: String, studentId: Long): JSONArray {
        val arr = JSONArray()
        readableDatabase.rawQuery(
            "SELECT id, original_name, extension, mime_type, size_bytes, created_at FROM uploaded_files WHERE session_id = ? AND student_id = ? ORDER BY created_at DESC",
            arrayOf(sessionId, studentId.toString())
        ).use { c ->
            while (c.moveToNext()) {
                arr.put(JSONObject()
                    .put("id", c.getString(0))
                    .put("name", c.getString(1))
                    .put("extension", c.getString(2))
                    .put("mimeType", c.getString(3))
                    .put("sizeBytes", c.getLong(4))
                    .put("createdAt", c.getString(5)))
            }
        }
        return arr
    }

    @Synchronized
    fun getStudentUploadStats(sessionId: String, studentId: Long): Pair<Int, Long> {
        readableDatabase.rawQuery(
            "SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM uploaded_files WHERE session_id = ? AND student_id = ?",
            arrayOf(sessionId, studentId.toString())
        ).use { c ->
            return if (c.moveToFirst()) c.getInt(0) to c.getLong(1) else 0 to 0L
        }
    }

    @Synchronized
    fun insertUploadedFile(
        sessionId: String,
        studentId: Long,
        originalName: String,
        storedName: String,
        extension: String,
        mimeType: String,
        sizeBytes: Long
    ): JSONObject {
        val id = UUID.randomUUID().toString()
        val now = nowIso()
        val cv = ContentValues().apply {
            put("id", id)
            put("session_id", sessionId)
            put("student_id", studentId)
            put("original_name", originalName)
            put("stored_name", storedName)
            put("extension", extension)
            put("mime_type", mimeType)
            put("size_bytes", sizeBytes)
            put("created_at", now)
        }
        writableDatabase.insertOrThrow("uploaded_files", null, cv)
        return JSONObject()
            .put("id", id)
            .put("name", originalName)
            .put("extension", extension)
            .put("mimeType", mimeType)
            .put("sizeBytes", sizeBytes)
            .put("createdAt", now)
    }

    @Synchronized
    fun getPendingRequestForStudent(studentId: Long): JSONObject? {
        readableDatabase.rawQuery(
            """
            SELECT r.id, r.file_id, r.status, r.created_at, f.original_name, f.extension, f.size_bytes
            FROM presentation_requests r
            JOIN uploaded_files f ON f.id = r.file_id
            WHERE r.student_id = ? AND r.status = 'pending'
            LIMIT 1
            """,
            arrayOf(studentId.toString())
        ).use { c ->
            if (!c.moveToFirst()) return null
            return JSONObject()
                .put("id", c.getString(0))
                .put("fileId", c.getString(1))
                .put("status", c.getString(2))
                .put("createdAt", c.getString(3))
                .put("file", JSONObject()
                    .put("id", c.getString(1))
                    .put("name", c.getString(4))
                    .put("extension", c.getString(5))
                    .put("sizeBytes", c.getLong(6)))
        }
    }

    @Synchronized
    fun createPresentationRequest(sessionId: String, studentId: Long, fileId: String?): JSONObject {
        if (fileId.isNullOrBlank()) throw ApiException(400, "Choose an uploaded file before requesting to present.")
        val ownsFile = readableDatabase.rawQuery(
            "SELECT original_name, extension, size_bytes FROM uploaded_files WHERE id = ? AND session_id = ? AND student_id = ? LIMIT 1",
            arrayOf(fileId, sessionId, studentId.toString())
        ).use { c ->
            if (!c.moveToFirst()) null else Triple(c.getString(0), c.getString(1), c.getLong(2))
        } ?: throw ApiException(404, "That uploaded file was not found in this session.")

        if (getPendingRequestForStudent(studentId) != null) {
            throw ApiException(409, "You already have a pending presentation request.")
        }

        val id = UUID.randomUUID().toString()
        val now = nowIso()
        val cv = ContentValues().apply {
            put("id", id)
            put("session_id", sessionId)
            put("student_id", studentId)
            put("file_id", fileId)
            put("status", "pending")
            put("created_at", now)
            put("updated_at", now)
        }
        writableDatabase.insertOrThrow("presentation_requests", null, cv)
        return JSONObject()
            .put("id", id)
            .put("fileId", fileId)
            .put("status", "pending")
            .put("createdAt", now)
            .put("file", JSONObject()
                .put("id", fileId)
                .put("name", ownsFile.first)
                .put("extension", ownsFile.second)
                .put("sizeBytes", ownsFile.third))
    }

    data class LiveRecord(
        val id: String,
        val sessionId: String,
        val studentId: Long,
        val studentName: String,
        val deviceType: String,
        val fileId: String,
        val originalName: String,
        val storedName: String,
        val extension: String,
        val mimeType: String,
        val sizeBytes: Long,
        val status: String,
        val presentationStatus: String?,
        val slideCount: Int,
        val currentSlide: Int,
        val startedAt: String?,
        val acceptedAt: String?,
        val completedAt: String?,
        val createdAt: String,
        val updatedAt: String
    ) {
        val contentType: String
            get() = when (extension.lowercase(Locale.US)) {
                ".pdf" -> "pdf"
                ".html" -> "html"
                ".mp4", ".webm" -> "video"
                ".mp3", ".wav", ".m4a", ".ogg" -> "audio"
                else -> "image"
            }

        fun toLiveJson(): JSONObject = JSONObject()
            .put("id", id)
            .put("sessionId", sessionId)
            .put("studentName", studentName)
            .put("deviceType", deviceType)
            .put("fileName", originalName)
            .put("fileExtension", extension)
            .put("contentType", contentType)
            .put("slideCount", slideCount)
            .put("currentSlide", currentSlide)
            .put("startedAt", startedAt ?: JSONObject.NULL)
            .put("contentUrl", "/api/presentation/live/content")
            .put("pageImageUrl", if (contentType == "pdf") "/api/presentation/live/page" else JSONObject.NULL)
    }

    private fun queryRequestRows(whereSql: String, args: Array<String>, orderSql: String = "", limitSql: String = ""): List<LiveRecord> {
        val list = mutableListOf<LiveRecord>()
        val sql = """
            SELECT
              r.id, r.session_id, r.student_id, s.name, s.device_type,
              r.file_id, f.original_name, f.stored_name, f.extension, f.mime_type, f.size_bytes,
              r.status, r.presentation_status, COALESCE(r.slide_count, 1), COALESCE(r.current_slide, 0),
              r.started_at, r.accepted_at, r.completed_at, r.created_at, r.updated_at
            FROM presentation_requests r
            JOIN session_students s ON s.id = r.student_id AND s.session_id = r.session_id
            JOIN uploaded_files f ON f.id = r.file_id AND f.session_id = r.session_id AND f.student_id = r.student_id
            WHERE $whereSql
            $orderSql $limitSql
        """
        readableDatabase.rawQuery(sql, args).use { c ->
            while (c.moveToNext()) {
                list.add(LiveRecord(
                    id = c.getString(0),
                    sessionId = c.getString(1),
                    studentId = c.getLong(2),
                    studentName = c.getString(3),
                    deviceType = c.getString(4),
                    fileId = c.getString(5),
                    originalName = c.getString(6),
                    storedName = c.getString(7),
                    extension = c.getString(8),
                    mimeType = c.getString(9),
                    sizeBytes = c.getLong(10),
                    status = c.getString(11),
                    presentationStatus = if (c.isNull(12)) null else c.getString(12),
                    slideCount = c.getInt(13),
                    currentSlide = c.getInt(14),
                    startedAt = if (c.isNull(15)) null else c.getString(15),
                    acceptedAt = if (c.isNull(16)) null else c.getString(16),
                    completedAt = if (c.isNull(17)) null else c.getString(17),
                    createdAt = c.getString(18),
                    updatedAt = c.getString(19)
                ))
            }
        }
        return list
    }

    @Synchronized
    fun getPresentationRequestById(requestId: String): LiveRecord? =
        queryRequestRows("r.id = ?", arrayOf(requestId), limitSql = "LIMIT 1").firstOrNull()

    @Synchronized
    fun getLivePresentation(sessionId: String): LiveRecord? =
        queryRequestRows("r.session_id = ? AND r.presentation_status = 'live'", arrayOf(sessionId), limitSql = "LIMIT 1").firstOrNull()

    @Synchronized
    fun getNextQueuedPresentation(sessionId: String): LiveRecord? =
        queryRequestRows(
            "r.session_id = ? AND r.presentation_status = 'queued'",
            arrayOf(sessionId),
            orderSql = "ORDER BY COALESCE(r.accepted_at, r.updated_at) ASC, r.rowid ASC",
            limitSql = "LIMIT 1"
        ).firstOrNull()

    @Synchronized
    fun getPublicPresentation(): JSONObject {
        val session = getActiveSession() ?: return JSONObject().put("active", false).put("presentation", JSONObject.NULL)
        val live = getLivePresentation(session.id)
        return JSONObject().put("active", true).put("presentation", live?.toLiveJson() ?: JSONObject.NULL)
    }

    @Synchronized
    fun getStudentPresentationState(sessionId: String, studentId: Long): JSONArray {
        val liveId = getLivePresentation(sessionId)?.id
        val nextId = getNextQueuedPresentation(sessionId)?.id
        val rows = queryRequestRows(
            "r.session_id = ? AND r.student_id = ?",
            arrayOf(sessionId, studentId.toString()),
            orderSql = "ORDER BY r.created_at DESC, r.rowid DESC",
            limitSql = "LIMIT 20"
        )
        val arr = JSONArray()
        for (row in rows) {
            val qStatus = when {
                row.id == liveId -> "live"
                row.id == nextId -> "next"
                else -> row.presentationStatus
            }
            arr.put(JSONObject()
                .put("id", row.id)
                .put("status", row.status)
                .put("presentationStatus", row.presentationStatus ?: JSONObject.NULL)
                .put("queueStatus", qStatus ?: JSONObject.NULL)
                .put("file", JSONObject()
                    .put("id", row.fileId)
                    .put("name", row.originalName)
                    .put("extension", row.extension)
                    .put("sizeBytes", row.sizeBytes))
                .put("slideCount", row.slideCount)
                .put("currentSlide", row.currentSlide)
                .put("canControl", row.presentationStatus == "live"))
        }
        return arr
    }

    @Synchronized
    fun acceptPresentationRequest(requestId: String, uploadsDir: File, pdfRenderer: PdfSlideRenderer): String {
        val row = queryRequestRows("r.id = ?", arrayOf(requestId), limitSql = "LIMIT 1").firstOrNull()
            ?: throw ApiException(404, "Presentation request not found.")
        if (row.status != "pending") throw ApiException(409, "This presentation request has already been handled.")

        val ext = row.extension.lowercase(Locale.US)
        if (ext == ".ppt" || ext == ".pptx") {
            throw ApiException(422, "PowerPoint conversion requires a Windows/Mac host. Please export as PDF and upload the PDF.")
        }

        val file = File(uploadsDir, row.storedName)
        if (!file.exists()) throw ApiException(404, "The uploaded presentation file is missing.")
        val slideCount = if (ext == ".pdf") pdfRenderer.countPages(file) else 1

        val now = nowIso()
        val hasLive = getLivePresentation(row.sessionId) != null
        val pStatus = if (hasLive) "queued" else "live"

        val cv = ContentValues().apply {
            put("status", "accepted")
            put("presentation_status", pStatus)
            put("accepted_at", now)
            put("slide_count", slideCount)
            put("current_slide", 0)
            if (!hasLive) put("started_at", now)
            put("updated_at", now)
        }
        writableDatabase.update("presentation_requests", cv, "id = ?", arrayOf(requestId))
        return row.sessionId
    }

    @Synchronized
    fun rejectPresentationRequest(requestId: String): String {
        val row = queryRequestRows("r.id = ?", arrayOf(requestId), limitSql = "LIMIT 1").firstOrNull()
            ?: throw ApiException(404, "Presentation request not found.")
        if (row.status != "pending") throw ApiException(409, "This presentation request has already been handled.")

        val cv = ContentValues().apply {
            put("status", "rejected")
            put("updated_at", nowIso())
        }
        writableDatabase.update("presentation_requests", cv, "id = ?", arrayOf(requestId))
        return row.sessionId
    }

    @Synchronized
    fun stopCurrentPresentation(pdfRenderer: PdfSlideRenderer, uploadsDir: File? = null, deleteFile: Boolean = false): LiveRecord? {
        val session = getActiveSession() ?: throw ApiException(404, "No classroom session is active.")
        val live = getLivePresentation(session.id) ?: return null
        val now = nowIso()

        val doneCv = ContentValues().apply {
            put("presentation_status", "completed")
            put("completed_at", now)
            put("updated_at", now)
        }
        writableDatabase.update("presentation_requests", doneCv, "id = ?", arrayOf(live.id))
        pdfRenderer.clearSlideImages(live.id)
        if (deleteFile && uploadsDir != null) {
            try { File(uploadsDir, live.storedName).delete() } catch (_: Exception) {}
        }

        val next = getNextQueuedPresentation(session.id) ?: return null
        val startCv = ContentValues().apply {
            put("presentation_status", "live")
            put("started_at", now)
            put("current_slide", 0)
            put("updated_at", now)
        }
        writableDatabase.update("presentation_requests", startCv, "id = ?", arrayOf(next.id))
        return getLivePresentation(session.id)
    }

    @Synchronized
    fun changeSlide(sessionId: String, slideIndex: Int, requiredStudentId: Long? = null): LiveRecord {
        val live = getLivePresentation(sessionId) ?: throw ApiException(404, "No presentation is currently live.")
        if (requiredStudentId != null && live.studentId != requiredStudentId) {
            throw ApiException(403, "Only the current presenter can control slides.")
        }
        if (slideIndex < 0 || slideIndex >= live.slideCount) {
            throw ApiException(400, "Choose a slide between 1 and ${live.slideCount}.")
        }
        val cv = ContentValues().apply {
            put("current_slide", slideIndex)
            put("updated_at", nowIso())
        }
        writableDatabase.update("presentation_requests", cv, "id = ?", arrayOf(live.id))
        return getLivePresentation(sessionId)!!
    }

    @Synchronized
    fun getDashboardSnapshot(uploadsDir: File? = null, pdfRenderer: PdfSlideRenderer? = null): JSONObject {
        val session = getActiveSession()
        if (session == null) {
            return JSONObject()
                .put("active", false)
                .put("session", JSONObject.NULL)
                .put("analytics", JSONObject().put("joined", 0).put("asking", 0).put("accepted", 0).put("watching", 0).put("phone", 0).put("laptop", 0))
                .put("pendingRequests", JSONArray())
                .put("approvedQueue", JSONArray())
                .put("livePresentation", JSONObject.NULL)
                .put("updatedAt", nowIso())
        }

        val live = getLivePresentation(session.id)
        val next = getNextQueuedPresentation(session.id)

        fun fileTypeLabel(ext: String): String = when (ext.lowercase(Locale.US)) {
            ".pdf" -> "PDF"
            ".ppt" -> "PPT"
            ".pptx" -> "PPTX"
            ".png" -> "PNG"
            ".jpg", ".jpeg" -> "JPG"
            ".html" -> "HTML"
            else -> ext.removePrefix(".").uppercase(Locale.US).ifEmpty { "FILE" }
        }

        fun resolvePageCount(r: LiveRecord): Any {
            val ext = r.extension.lowercase(Locale.US)
            if (ext in listOf(".png", ".jpg", ".jpeg", ".html", ".mp4", ".webm", ".mp3", ".wav", ".m4a", ".ogg")) return 1
            if (ext == ".pdf") {
                if (r.status == "accepted" && r.slideCount > 0) return r.slideCount
                if (uploadsDir != null && pdfRenderer != null) {
                    val f = File(uploadsDir, r.storedName)
                    if (f.exists()) {
                        return try { pdfRenderer.countPages(f) } catch (_: Exception) { JSONObject.NULL }
                    }
                }
            }
            return JSONObject.NULL
        }

        fun toDashboardRow(r: LiveRecord): JSONObject {
            val qStatus = when {
                r.id == live?.id -> "live"
                r.id == next?.id -> "next"
                else -> r.presentationStatus
            }
            val extLower = r.extension.lowercase(Locale.US)
            val hasThumb = extLower in listOf(".pdf", ".png", ".jpg", ".jpeg", ".mp4", ".webm", ".mp3", ".wav", ".m4a", ".ogg")
            return JSONObject()
                .put("id", r.id)
                .put("status", r.status)
                .put("queueStatus", qStatus ?: JSONObject.NULL)
                .put("presentationStatus", r.presentationStatus ?: JSONObject.NULL)
                .put("createdAt", r.createdAt)
                .put("acceptedAt", if (r.status == "accepted") (r.acceptedAt ?: r.updatedAt) else JSONObject.NULL)
                .put("startedAt", r.startedAt ?: JSONObject.NULL)
                .put("completedAt", r.completedAt ?: JSONObject.NULL)
                .put("slideCount", r.slideCount)
                .put("currentSlide", r.currentSlide)
                .put("student", JSONObject()
                    .put("id", r.studentId)
                    .put("name", r.studentName)
                    .put("deviceType", r.deviceType)
                    .put("joinedAt", r.createdAt))
                .put("file", JSONObject()
                    .put("id", r.fileId)
                    .put("name", r.originalName)
                    .put("extension", r.extension)
                    .put("typeLabel", fileTypeLabel(r.extension))
                    .put("sizeBytes", r.sizeBytes)
                    .put("pageCount", resolvePageCount(r))
                    .put("thumbnailUrl", if (hasThumb) "/api/presentation/requests/${r.id}/thumbnail" else JSONObject.NULL)
                    .put("createdAt", r.createdAt))
        }

        val pending = JSONArray()
        queryRequestRows("r.session_id = ? AND r.status = 'pending'", arrayOf(session.id), "ORDER BY r.created_at ASC, r.rowid ASC")
            .forEach { pending.put(toDashboardRow(it)) }

        val approved = JSONArray()
        queryRequestRows("r.session_id = ? AND r.status = 'accepted'", arrayOf(session.id), "ORDER BY COALESCE(r.accepted_at, r.updated_at) ASC, r.rowid ASC")
            .forEach { approved.put(toDashboardRow(it)) }

        val analytics = JSONObject()
        readableDatabase.rawQuery(
            """
            SELECT
              COUNT(*),
              COALESCE(SUM(CASE WHEN device_type = 'phone' THEN 1 ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN device_type = 'laptop' THEN 1 ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN EXISTS (SELECT 1 FROM presentation_requests WHERE session_id = s.session_id AND student_id = s.id AND status = 'pending') THEN 1 ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN EXISTS (SELECT 1 FROM presentation_requests WHERE session_id = s.session_id AND student_id = s.id AND status = 'accepted') THEN 1 ELSE 0 END), 0),
              COALESCE(SUM(CASE WHEN NOT EXISTS (SELECT 1 FROM presentation_requests WHERE session_id = s.session_id AND student_id = s.id AND status IN ('pending', 'accepted')) THEN 1 ELSE 0 END), 0)
            FROM session_students s
            WHERE s.session_id = ?
            """,
            arrayOf(session.id)
        ).use { c ->
            if (c.moveToFirst()) {
                analytics
                    .put("joined", c.getInt(0))
                    .put("phone", c.getInt(1))
                    .put("laptop", c.getInt(2))
                    .put("asking", c.getInt(3))
                    .put("accepted", c.getInt(4))
                    .put("watching", c.getInt(5))
            }
        }

        return JSONObject()
            .put("active", true)
            .put("session", JSONObject().put("id", session.id).put("startedAt", session.startedAt))
            .put("analytics", analytics)
            .put("pendingRequests", pending)
            .put("approvedQueue", approved)
            .put("livePresentation", live?.let { toDashboardRow(it) } ?: JSONObject.NULL)
            .put("updatedAt", nowIso())
    }
}
