package com.unicast.offline

import android.content.Context
import io.ktor.http.ContentType
import io.ktor.http.Cookie
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.PartData
import io.ktor.http.content.forEachPart
import io.ktor.http.content.streamProvider
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.call
import io.ktor.server.application.install
import io.ktor.server.cio.CIO
import io.ktor.server.engine.ApplicationEngine
import io.ktor.server.engine.embeddedServer
import io.ktor.server.request.receiveMultipart
import io.ktor.server.request.receiveText
import io.ktor.server.response.header
import io.ktor.server.response.respondBytes
import io.ktor.server.response.respondFile
import io.ktor.server.response.respondRedirect
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.routing
import io.ktor.server.websocket.WebSockets
import io.ktor.server.websocket.webSocket
import io.ktor.websocket.DefaultWebSocketSession
import io.ktor.websocket.Frame
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.Locale
import java.util.UUID
import java.util.concurrent.CopyOnWriteArraySet

class UniCastServer(
    private val context: Context,
    val db: UniCastDatabase,
    private val port: Int = 3000
) {
    private val startedAt = System.currentTimeMillis()
    private val uploadsDir = File(context.filesDir, "uploads").apply { mkdirs() }
    private val slideCacheDir = File(uploadsDir, ".presentations/pages").apply { mkdirs() }
    private val pdfRenderer = PdfSlideRenderer(slideCacheDir)
    private val wsClients = CopyOnWriteArraySet<DefaultWebSocketSession>()
    private val broadcastScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private var engine: ApplicationEngine? = null

    private val lecturerCookie = "unicast_lecturer"
    private val studentCookie = "unicast_student"
    private val maxFileSizeBytes = 150L * 1024 * 1024
    private val maxFiles = 10
    private val maxTotalSizeBytes = 250L * 1024 * 1024

    private val allowedTypes = mapOf(
        ".pdf" to "application/pdf",
        ".png" to "image/png",
        ".jpg" to "image/jpeg",
        ".jpeg" to "image/jpeg",
        ".html" to "text/html",
        ".mp4" to "video/mp4",
        ".webm" to "video/webm",
        ".mp3" to "audio/mpeg",
        ".wav" to "audio/wav",
        ".m4a" to "audio/mp4",
        ".ogg" to "audio/ogg",
        ".ppt" to "application/vnd.ms-powerpoint",
        ".pptx" to "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    )

    fun start() {
        if (engine != null) return
        pdfRenderer.clearSlideImages(null)

        engine = embeddedServer(CIO, port = port, host = "0.0.0.0") {
            install(WebSockets)

            routing {
                // Real-time WebSocket endpoint + drop-in /socket.io/socket.io.js shim
                webSocket("/ws") {
                    wsClients.add(this)
                    try {
                        for (frame in incoming) {
                            // Server pushes events; ignore client frames
                        }
                    } finally {
                        wsClients.remove(this)
                    }
                }

                get("/socket.io/socket.io.js") {
                    call.respondText(socketIoShimJs(), ContentType.Application.JavaScript)
                }

                // Health
                get("/api/health") {
                    val base = NetworkUtils.classroomBaseUrl(port)
                    val uptime = (System.currentTimeMillis() - startedAt) / 1000L
                    val body = JSONObject()
                        .put("status", "ok")
                        .put("service", "UniCast API")
                        .put("mode", "offline")
                        .put("platform", "android")
                        .put("publicBaseUrl", base)
                        .put("internetRequired", false)
                        .put("uptimeSeconds", uptime)
                    call.respondJson(body)
                }

                // Auth
                get("/api/auth/status") {
                    call.respondJson(JSONObject().put("configured", db.hasLecturerAccount()))
                }

                get("/api/auth/session") {
                    val lecturer = db.getLecturerBySessionToken(call.request.cookies[lecturerCookie])
                    call.respondJson(JSONObject()
                        .put("authenticated", lecturer != null)
                        .put("lecturer", lecturer ?: JSONObject.NULL)
                        .put("configured", db.hasLecturerAccount()))
                }

                post("/api/auth/login") {
                    val json = call.readJsonBody()
                    val username = json.optString("username", "").trim()
                    val password = json.optString("password", "")
                    if (username.isEmpty() || password.isEmpty()) {
                        call.respondError(400, "Enter a valid lecturer username and password.")
                        return@post
                    }
                    val lecturer = db.verifyLecturer(username, password)
                    if (lecturer == null) {
                        call.respondError(401, "The username or password is incorrect.")
                        return@post
                    }
                    val token = db.createLecturerSession(lecturer.getLong("id"))
                    call.response.cookies.append(
                        Cookie(name = lecturerCookie, value = token, httpOnly = true, path = "/", maxAge = 12 * 3600)
                    )
                    call.respondJson(JSONObject().put("lecturer", lecturer))
                }

                post("/api/auth/logout") {
                    val token = call.request.cookies[lecturerCookie]
                    db.deleteLecturerSession(token)
                    call.response.cookies.append(
                        Cookie(name = lecturerCookie, value = "", httpOnly = true, path = "/", maxAge = 0)
                    )
                    call.respondJson(JSONObject().put("ok", true))
                }

                get("/api/auth/me") {
                    val lecturer = db.getLecturerBySessionToken(call.request.cookies[lecturerCookie])
                    if (lecturer == null) {
                        call.respondError(401, "Lecturer sign-in required.")
                        return@get
                    }
                    call.respondJson(JSONObject().put("lecturer", lecturer))
                }

                // Sessions
                get("/api/session/public") {
                    call.respondJson(describePublicSession())
                }

                get("/api/session/lecturer") {
                    if (db.getLecturerBySessionToken(call.request.cookies[lecturerCookie]) == null) {
                        call.respondError(401, "Lecturer sign-in required.")
                        return@get
                    }
                    call.respondJson(describePublicSession())
                }

                post("/api/session/start") {
                    if (db.getLecturerBySessionToken(call.request.cookies[lecturerCookie]) == null) {
                        call.respondError(401, "Lecturer sign-in required.")
                        return@post
                    }
                    val started = db.startSession()
                    if (started == null) {
                        call.respondError(409, "A classroom session is already active.")
                        return@post
                    }
                    pdfRenderer.clearSlideImages(null)
                    val payload = describePublicSession()
                    broadcast("session:updated", payload)
                    call.respondJson(payload, HttpStatusCode.Created)
                }

                post("/api/session/end") {
                    if (db.getLecturerBySessionToken(call.request.cookies[lecturerCookie]) == null) {
                        call.respondError(401, "Lecturer sign-in required.")
                        return@post
                    }
                    db.endSession()
                    pdfRenderer.clearSlideImages(null)
                    val payload = JSONObject().put("active", false).put("session", JSONObject.NULL)
                    broadcast("session:updated", payload)
                    call.respondJson(payload)
                }

                get("/api/session/verify/{joinToken}") {
                    val joinToken = call.parameters["joinToken"] ?: ""
                    val session = db.findSessionByJoinToken(joinToken)
                    if (session == null) {
                        call.respondJson(JSONObject()
                            .put("valid", false)
                            .put("mode", "offline")
                            .put("student", JSONObject.NULL)
                            .put("error", "This session is not active."))
                        return@get
                    }
                    val student = db.getStudentForSession(joinToken, call.request.cookies[studentCookie])
                    val studentJson = student?.let {
                        JSONObject().put("id", it.id).put("name", it.name).put("deviceType", it.deviceType).put("joinedAt", it.joinedAt)
                    }
                    call.respondJson(JSONObject()
                        .put("valid", true)
                        .put("session", JSONObject().put("id", session.id).put("startedAt", session.startedAt).put("mode", "offline"))
                        .put("student", studentJson ?: JSONObject.NULL)
                        .put("files", if (student != null) db.getFilesForStudent(session.id, student.id) else org.json.JSONArray())
                        .put("pendingRequest", student?.let { db.getPendingRequestForStudent(it.id) } ?: JSONObject.NULL)
                        .put("presentationRequests", if (student != null) db.getStudentPresentationState(session.id, student.id) else org.json.JSONArray())
                        .put("limits", uploadLimitsJson()))
                }

                post("/api/session/join/{joinToken}") {
                    val joinToken = call.parameters["joinToken"] ?: ""
                    val json = call.readJsonBody()
                    val name = json.optString("name", "").trim()
                    val deviceType = json.optString("deviceType", "")
                    if (name.isEmpty() || name.length > 80 || deviceType !in listOf("phone", "laptop")) {
                        call.respondError(400, "Enter a valid student name and device type.")
                        return@post
                    }
                    val joined = db.joinSession(joinToken, call.request.cookies[studentCookie], name, deviceType)
                    if (joined == null) {
                        call.respondError(404, "This session is not active.")
                        return@post
                    }
                    call.response.cookies.append(
                        Cookie(name = studentCookie, value = joined.first, httpOnly = true, path = "/", maxAge = 12 * 3600)
                    )
                    broadcast("student:joined", JSONObject().put("sessionId", joined.second.getJSONObject("session").getString("id")))
                    call.respondJson(joined.second)
                }

                // Upload limits & student file upload
                get("/api/session/upload-limits") {
                    call.respondJson(uploadLimitsJson())
                }

                post("/api/session/files/{joinToken}") {
                    val joinToken = call.parameters["joinToken"] ?: ""
                    val session = db.findSessionByJoinToken(joinToken)
                    if (session == null) {
                        call.respondError(404, "This session is not active.")
                        return@post
                    }
                    val student = db.getStudentForSession(joinToken, call.request.cookies[studentCookie])
                    if (student == null) {
                        call.respondError(401, "Join this session with your name before uploading.")
                        return@post
                    }

                    val (count, totalSize) = db.getStudentUploadStats(session.id, student.id)
                    if (count >= maxFiles) {
                        call.respondError(400, "You can upload up to $maxFiles files in one session.")
                        return@post
                    }

                    var uploadedFile: File? = null
                    var originalName = ""
                    try {
                        val multipart = call.receiveMultipart()
                        multipart.forEachPart { part ->
                            if (part is PartData.FileItem && uploadedFile == null) {
                                originalName = (part.originalFileName ?: "presentation.pdf")
                                    .replace('\\', '/').substringAfterLast('/').trim()
                                val ext = "." + originalName.substringAfterLast('.', "").lowercase(Locale.US)
                                if (ext == ".ppt" || ext == ".pptx") {
                                    part.dispose()
                                    throw ApiException(422, "Android smartboard mode supports PDF, PNG, JPG, and HTML. Please export your PowerPoint as PDF and upload the PDF.")
                                }
                                if (!allowedTypes.containsKey(ext)) {
                                    part.dispose()
                                    throw ApiException(400, "Unsupported file type. Upload a PDF, PNG, JPG, or HTML file.")
                                }
                                val storedName = "${UUID.randomUUID()}$ext"
                                val target = File(uploadsDir, storedName)
                                var written = 0L
                                part.streamProvider().use { input ->
                                    FileOutputStream(target).use { output ->
                                        val buf = ByteArray(16 * 1024)
                                        while (true) {
                                            val n = input.read(buf)
                                            if (n <= 0) break
                                            written += n
                                            if (written > maxFileSizeBytes || totalSize + written > maxTotalSizeBytes) {
                                                throw ApiException(413, "File exceeds the upload size limit.")
                                            }
                                            output.write(buf, 0, n)
                                        }
                                    }
                                }
                                uploadedFile = target
                            }
                            part.dispose()
                        }

                        val saved = uploadedFile ?: throw ApiException(400, "Choose a file to upload.")
                        val ext = "." + saved.name.substringAfterLast('.', "").lowercase(Locale.US)
                        val mime = allowedTypes[ext] ?: "application/octet-stream"
                        val fileJson = db.insertUploadedFile(
                            session.id, student.id, originalName, saved.name, ext, mime, saved.length()
                        )
                        broadcast("presentation:updated", JSONObject().put("sessionId", session.id))
                        call.respondJson(JSONObject().put("file", fileJson), HttpStatusCode.Created)
                    } catch (e: ApiException) {
                        uploadedFile?.delete()
                        call.respondError(e.statusCode, e.message ?: "Upload failed.")
                    } catch (e: Exception) {
                        uploadedFile?.delete()
                        call.respondError(500, e.message ?: "Upload failed.")
                    }
                }

                post("/api/session/request/{joinToken}") {
                    val joinToken = call.parameters["joinToken"] ?: ""
                    val session = db.findSessionByJoinToken(joinToken)
                    if (session == null) {
                        call.respondError(404, "This session is not active.")
                        return@post
                    }
                    val student = db.getStudentForSession(joinToken, call.request.cookies[studentCookie])
                    if (student == null) {
                        call.respondError(401, "Join this session with your name before requesting to present.")
                        return@post
                    }
                    try {
                        val body = call.readJsonBody()
                        val req = db.createPresentationRequest(session.id, student.id, body.optString("fileId", ""))
                        broadcast("presentation:updated", JSONObject().put("sessionId", session.id))
                        call.respondJson(JSONObject().put("request", req), HttpStatusCode.Created)
                    } catch (e: ApiException) {
                        call.respondError(e.statusCode, e.message ?: "Request failed.")
                    }
                }

                // Presentation routes
                get("/api/presentation/public") {
                    call.respondJson(db.getPublicPresentation())
                }

                get("/api/presentation/live/page") {
                    try {
                        val session = db.getActiveSession() ?: throw ApiException(404, "No classroom session is active.")
                        val live = db.getLivePresentation(session.id) ?: throw ApiException(404, "No presentation is currently live.")
                        val slide = call.request.queryParameters["slide"]?.toIntOrNull() ?: (live.currentSlide + 1)
                        val pdfFile = File(uploadsDir, live.storedName)
                        val png = pdfRenderer.renderPagePng(pdfFile, slide, live.id)
                        call.response.header(HttpHeaders.CacheControl, "no-store")
                        call.respondBytes(png, ContentType.Image.PNG)
                    } catch (e: ApiException) {
                        call.respondError(e.statusCode, e.message ?: "Unable to render slide.")
                    } catch (e: Exception) {
                        call.respondError(422, e.message ?: "This slide could not be prepared.")
                    }
                }

                get("/api/presentation/live/content") {
                    val session = db.getActiveSession()
                    val live = session?.let { db.getLivePresentation(it.id) }
                    if (live == null) {
                        call.respondError(404, "No presentation is currently live.")
                        return@get
                    }
                    val file = File(uploadsDir, live.storedName)
                    if (!file.exists()) {
                        call.respondError(404, "Presentation file not found.")
                        return@get
                    }
                    call.response.header(HttpHeaders.CacheControl, "no-store")
                    if (live.contentType == "html") {
                        call.response.header(
                            "Content-Security-Policy",
                            "sandbox allow-scripts; default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; media-src data: blob:; connect-src 'none'"
                        )
                        call.respondText(file.readText(Charsets.UTF_8), ContentType.Text.Html)
                    } else {
                        call.respondFile(file)
                    }
                }

                get("/api/presentation/live/download") {
                    val session = db.getActiveSession()
                    val live = session?.let { db.getLivePresentation(it.id) }
                    if (live == null) {
                        call.respondError(404, "No presentation is currently live.")
                        return@get
                    }
                    val file = File(uploadsDir, live.storedName)
                    if (!file.exists()) {
                        call.respondError(404, "Presentation file not found.")
                        return@get
                    }
                    val safeName = live.originalName.replace("\"", "")
                    call.response.header(HttpHeaders.CacheControl, "no-store")
                    call.response.header(
                        HttpHeaders.ContentDisposition,
                        "attachment; filename=\"$safeName\""
                    )
                    call.respondFile(file)
                }

                get("/api/presentation/requests/{requestId}/thumbnail") {
                    if (db.getLecturerBySessionToken(call.request.cookies[lecturerCookie]) == null) {
                        call.respondError(401, "Lecturer sign-in required.")
                        return@get
                    }
                    val reqId = call.parameters["requestId"] ?: ""
                    val rec = db.getPresentationRequestById(reqId)
                    if (rec == null) {
                        call.respondError(404, "Presentation request not found.")
                        return@get
                    }
                    val file = File(uploadsDir, rec.storedName)
                    if (!file.exists()) {
                        call.respondError(404, "Uploaded file not found.")
                        return@get
                    }
                    val ext = rec.extension.lowercase(Locale.US)
                    call.response.header(HttpHeaders.CacheControl, "private, max-age=300")
                    when (ext) {
                        ".pdf" -> {
                            try {
                                val pageNum = call.request.queryParameters["page"]?.toIntOrNull() ?: 1
                                val png = pdfRenderer.renderThumbnailPng(file, rec.id, pageNum)
                                call.respondBytes(png, ContentType.Image.PNG)
                            } catch (e: Exception) {
                                call.respondError(422, e.message ?: "Unable to render thumbnail.")
                            }
                        }
                        ".png", ".jpg", ".jpeg", ".mp4", ".webm", ".mp3", ".wav", ".m4a", ".ogg" -> call.respondFile(file)
                        else -> call.respondError(404, "No thumbnail available.")
                    }
                }

                post("/api/presentation/requests/{requestId}/accept") {
                    if (db.getLecturerBySessionToken(call.request.cookies[lecturerCookie]) == null) {
                        call.respondError(401, "Lecturer sign-in required.")
                        return@post
                    }
                    try {
                        val sessionId = db.acceptPresentationRequest(call.parameters["requestId"] ?: "", uploadsDir, pdfRenderer)
                        broadcast("presentation:updated", JSONObject().put("sessionId", sessionId))
                        call.respondJson(JSONObject().put("ok", true))
                    } catch (e: ApiException) {
                        call.respondError(e.statusCode, e.message ?: "Could not accept request.")
                    }
                }

                post("/api/presentation/requests/{requestId}/reject") {
                    if (db.getLecturerBySessionToken(call.request.cookies[lecturerCookie]) == null) {
                        call.respondError(401, "Lecturer sign-in required.")
                        return@post
                    }
                    try {
                        val sessionId = db.rejectPresentationRequest(call.parameters["requestId"] ?: "")
                        broadcast("presentation:updated", JSONObject().put("sessionId", sessionId))
                        call.respondJson(JSONObject().put("ok", true))
                    } catch (e: ApiException) {
                        call.respondError(e.statusCode, e.message ?: "Could not reject request.")
                    }
                }

                post("/api/presentation/stop") {
                    try {
                        val sessionId = db.getActiveSession()?.id
                        val deleteFile = call.readJsonBody().optBoolean("deleteFile", false)
                        val nextLive = db.stopCurrentPresentation(pdfRenderer, uploadsDir, deleteFile)
                        broadcast("presentation:updated", JSONObject().apply { if (sessionId != null) put("sessionId", sessionId) })
                        call.respondJson(JSONObject()
                            .put("ok", true)
                            .put("presentation", nextLive?.toLiveJson() ?: JSONObject.NULL))
                    } catch (e: ApiException) {
                        call.respondError(e.statusCode, e.message ?: "Could not stop presentation.")
                    }
                }

                post("/api/presentation/slides/live") {
                    try {
                        val session = db.getActiveSession() ?: throw ApiException(404, "No classroom session is active.")
                        val slide = call.readJsonBody().optInt("slide", -1)
                        val live = db.changeSlide(session.id, slide)
                        broadcast("presentation:updated", JSONObject().put("sessionId", session.id))
                        call.respondJson(JSONObject().put("presentation", live.toLiveJson()))
                    } catch (e: ApiException) {
                        call.respondError(e.statusCode, e.message ?: "Could not change slide.")
                    }
                }

                post("/api/presentation/slides/{joinToken}") {
                    val joinToken = call.parameters["joinToken"] ?: ""
                    val session = db.findSessionByJoinToken(joinToken)
                    if (session == null) {
                        call.respondError(404, "This session is not active.")
                        return@post
                    }
                    val student = db.getStudentForSession(joinToken, call.request.cookies[studentCookie])
                    if (student == null) {
                        call.respondError(401, "Join this session first.")
                        return@post
                    }
                    try {
                        val slide = call.readJsonBody().optInt("slide", -1)
                        val live = db.changeSlide(session.id, slide, student.id)
                        broadcast("presentation:updated", JSONObject().put("sessionId", session.id))
                        call.respondJson(JSONObject().put("presentation", live.toLiveJson()))
                    } catch (e: ApiException) {
                        call.respondError(e.statusCode, e.message ?: "Could not change slide.")
                    }
                }

                // Dashboard
                get("/api/dashboard") {
                    if (db.getLecturerBySessionToken(call.request.cookies[lecturerCookie]) == null) {
                        call.respondError(401, "Lecturer sign-in required.")
                        return@get
                    }
                    call.respondJson(db.getDashboardSnapshot(uploadsDir, pdfRenderer))
                }

                // Page routes
                get("/dashboard") {
                    if (db.getLecturerBySessionToken(call.request.cookies[lecturerCookie]) == null) {
                        call.respondRedirect("/?login=dashboard")
                        return@get
                    }
                    call.serveAsset("pages/dashboard.html", ContentType.Text.Html)
                }

                get("/join/{joinToken}") { call.serveAsset("public/join.html", ContentType.Text.Html) }
                get("/join/{joinToken}/upload") { call.serveAsset("public/join.html", ContentType.Text.Html) }
                get("/scan") { call.serveAsset("public/join.html", ContentType.Text.Html) }
                get("/") { call.serveAsset("public/index.html", ContentType.Text.Html) }

                // Static files from assets/public/
                get("/{path...}") {
                    val segments = call.parameters.getAll("path").orEmpty()
                    val rel = segments.joinToString("/").trimStart('/')
                    if (rel.contains("..")) {
                        call.respondText("Not found", status = HttpStatusCode.NotFound)
                        return@get
                    }
                    val candidate = if (assetExists("public/$rel")) "public/$rel"
                    else if (assetExists("public/$rel.html")) "public/$rel.html"
                    else null

                    if (candidate == null) {
                        call.respondText("Page not found.", status = HttpStatusCode.NotFound)
                    } else {
                        call.serveAsset(candidate, guessContentType(candidate))
                    }
                }
            }
        }.start(wait = false)
    }

    fun stop() {
        try {
            engine?.stop(500, 1500)
        } catch (_: Exception) {
        } finally {
            engine = null
            wsClients.clear()
        }
    }

    private fun describePublicSession(): JSONObject {
        val session = db.getActiveSession()
            ?: return JSONObject().put("active", false).put("session", JSONObject.NULL)
        val joinUrl = "${NetworkUtils.classroomBaseUrl(port)}/join/${session.joinToken}"
        val qrCode = NetworkUtils.generateQrDataUrl(joinUrl)
        return JSONObject()
            .put("active", true)
            .put("session", JSONObject()
                .put("id", session.id)
                .put("joinUrl", joinUrl)
                .put("qrCode", qrCode)
                .put("startedAt", session.startedAt)
                .put("mode", "offline"))
    }

    private fun uploadLimitsJson(): JSONObject = JSONObject()
        .put("maxFileSizeBytes", maxFileSizeBytes)
        .put("maxFiles", maxFiles)
        .put("maxTotalSizeBytes", maxTotalSizeBytes)

    private fun broadcast(event: String, payload: JSONObject) {
        val message = JSONObject().put("event", event).put("data", payload).toString()
        broadcastScope.launch {
            for (client in wsClients) {
                try {
                    client.send(Frame.Text(message))
                } catch (_: Exception) {
                    wsClients.remove(client)
                }
            }
        }
    }

    private fun assetExists(path: String): Boolean = try {
        context.assets.open(path).use { true }
    } catch (_: Exception) {
        false
    }

    private suspend fun ApplicationCall.serveAsset(path: String, contentType: ContentType) {
        try {
            val bytes = context.assets.open(path).use { it.readBytes() }
            response.header(HttpHeaders.CacheControl, "no-store")
            respondBytes(bytes, contentType)
        } catch (_: Exception) {
            respondText("Page not found.", status = HttpStatusCode.NotFound)
        }
    }

    private suspend fun ApplicationCall.readJsonBody(): JSONObject = try {
        val text = receiveText()
        if (text.isBlank()) JSONObject() else JSONObject(text)
    } catch (_: Exception) {
        JSONObject()
    }

    private suspend fun ApplicationCall.respondJson(json: JSONObject, status: HttpStatusCode = HttpStatusCode.OK) {
        response.header(HttpHeaders.CacheControl, "no-store")
        respondText(json.toString(), ContentType.Application.Json, status)
    }

    private suspend fun ApplicationCall.respondError(statusCode: Int, message: String) {
        respondJson(JSONObject().put("error", message), HttpStatusCode.fromValue(statusCode))
    }

    private fun guessContentType(path: String): ContentType = when (path.substringAfterLast('.', "").lowercase(Locale.US)) {
        "html" -> ContentType.Text.Html
        "js" -> ContentType.Application.JavaScript
        "css" -> ContentType.Text.CSS
        "svg" -> ContentType.Image.SVG
        "png" -> ContentType.Image.PNG
        "jpg", "jpeg" -> ContentType.Image.JPEG
        "json" -> ContentType.Application.Json
        else -> ContentType.Text.Plain
    }

    private fun socketIoShimJs(): String = """
        (function () {
          window.io = function () {
            var listeners = {};
            var ws = null;
            function emitLocal(ev, data) {
              (listeners[ev] || []).forEach(function (fn) {
                try { fn(data); } catch (e) {}
              });
            }
            function connect() {
              var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
              ws = new WebSocket(proto + '//' + location.host + '/ws');
              ws.onopen = function () { emitLocal('connect'); };
              ws.onclose = function () {
                emitLocal('disconnect');
                setTimeout(connect, 2000);
              };
              ws.onerror = function () { emitLocal('connect_error'); };
              ws.onmessage = function (e) {
                try {
                  var msg = JSON.parse(e.data);
                  if (msg && msg.event) emitLocal(msg.event, msg.data);
                } catch (err) {}
              };
            }
            connect();
            return {
              on: function (ev, fn) {
                listeners[ev] = listeners[ev] || [];
                listeners[ev].push(fn);
              }
            };
          };
        })();
    """.trimIndent()
}
