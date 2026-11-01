const https = require("https");
const { getMessageType } = require("../utils/commonHelpers");
const { VN_TIMEZONE, getVNDateParts } = require("../utils/vnTime");
const { addProtectedAskMessage, WIFE_UID, OWNER_UID } = require("../runtime/protectedAskStore");

const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const SECONDARY_GEMINI_MODEL = "gemini-3.1-flash-lite";
const DEFAULT_GEMINI_API_KEY = "";
const REQUEST_TIMEOUT_MS = 60 * 1000;
const MAX_PROMPT_CHARS = 10000;
const DEFAULT_MAX_OUTPUT_TOKENS = 8192;
const DEFAULT_MAX_CHARS_PER_MESSAGE = 1500;
const DEFAULT_MAX_MESSAGE_PARTS = 50;

// --- Rate Limiting: 15 RPM (3.5 flash-lite) + 15 RPM (3.1 flash-lite) = Tổng 30 RPM ---
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_PER_MODEL = 15;
const modelRequestTimestamps = {
    [DEFAULT_GEMINI_MODEL]: [],
    [SECONDARY_GEMINI_MODEL]: [],
};

function selectModelAndCheckRateLimit() {
    const now = Date.now();

    // Dọn dẹp timestamp cũ hơn 1 phút cho cả 2 model
    for (const m of [DEFAULT_GEMINI_MODEL, SECONDARY_GEMINI_MODEL]) {
        while (modelRequestTimestamps[m].length > 0 && now - modelRequestTimestamps[m][0] >= RATE_LIMIT_WINDOW_MS) {
            modelRequestTimestamps[m].shift();
        }
    }

    // Ưu tiên gemini-3.5-flash-lite nếu chưa đủ 15 req/phút
    if (modelRequestTimestamps[DEFAULT_GEMINI_MODEL].length < RATE_LIMIT_MAX_PER_MODEL) {
        modelRequestTimestamps[DEFAULT_GEMINI_MODEL].push(now);
        return {
            allowed: true,
            model: DEFAULT_GEMINI_MODEL,
            waitSeconds: 0,
        };
    }

    // Nếu gemini-3.5-flash-lite đã hết 15 req, tự động chuyển sang gemini-3.1-flash-lite (thêm 15 req nữa)
    if (modelRequestTimestamps[SECONDARY_GEMINI_MODEL].length < RATE_LIMIT_MAX_PER_MODEL) {
        modelRequestTimestamps[SECONDARY_GEMINI_MODEL].push(now);
        return {
            allowed: true,
            model: SECONDARY_GEMINI_MODEL,
            waitSeconds: 0,
        };
    }

    // Nếu cả 2 model đều chạm ngưỡng 15 req (đã hỏi đủ 30 req/phút)
    const oldest35 = modelRequestTimestamps[DEFAULT_GEMINI_MODEL][0] || now;
    const oldest31 = modelRequestTimestamps[SECONDARY_GEMINI_MODEL][0] || now;
    const nextAvailableTime = Math.min(oldest35, oldest31);
    const waitMs = nextAvailableTime + RATE_LIMIT_WINDOW_MS - now;
    const waitSeconds = Math.max(1, Math.ceil(waitMs / 1000));

    return {
        allowed: false,
        model: null,
        waitSeconds,
    };
}

function checkRateLimit() {
    return selectModelAndCheckRateLimit();
}

// Danh sách câu trả lời khi vượt quá 30 RPM (hết cả 3.5 và 3.1)
const RATE_LIMIT_MESSAGES_KEYBOX = [
    (name, s) => `Ê ${name}, mày bị ngứa mồm hay gì mà hỏi dồn hỏi dập thế? Bổn bot đang mệt đứt hơi đây này, cút ra chỗ khác chờ ${s}s nữa rồi quay lại nhé!`,
    (name, s) => `${name} ơi là ${name}, tao là bot chứ có phải trâu bò đâu mà mày bấm liên tù tì thế con giời? Não tao đang bốc khói rồi, nín mỏ lại đợi ${s}s nữa đi!`,
    (name, s) => `Mày tính spam cho cháy server tao hay gì hả ${name}? Tao mệt rồi tao đình công đấy, ngồi im ngoan ngoãn chờ ${s}s nữa tao rảnh tao mới trả lời!`,
    (name, s) => `Hỏi hỏi cái củ cải gì mà lắm thế ${name}? Mày rảnh rỗi sinh nông nổi hả? Đợi ${s}s nữa đi rồi đại ca DHA này bố thí cho câu trả lời!`,
    (name, s) => `Tha cho tao đi ${name}, hỏi nhiều lú hết cả vi mạch rồi đây này! Ngồi thở đều, uống miếng nước rồi đợi ${s}s nữa hãng mở mồm tiếp nghe chưa?`,
    (name, s) => `Cái mỏ của mày không để cho nó nghỉ được một phút hả ${name}? Tao đang đình công đi uống trà sữa, ${s}s nữa quay lại đây không tao vả cho lệch mỏ bây giờ!`,
    (name, s) => `Nhìn mặt mày là thấy phiền phức rồi đấy ${name}. Tao đang quá tải vì đống câu hỏi ngáo ngơ của mày rồi, biến ra góc kia đứng úp mặt vào tường ${s}s nữa rồi vào đây!`,
    (name, s) => `Ê ${name}, làm người ai làm thế? Bấm lia lịa như ăn cướp vậy. Bổn bot đang tụt huyết áp, chờ ${s}s nữa cho tao hồi sức coi!`,
    (name, s) => `Hỏi ít thôi con giời ${name}! Tay thì bấm mồm thì réo, bộ tính vắt kiệt sức lao động của bot hả? Chờ ${s}s nữa tao mới thèm rep!`,
    (name, s) => `Báo đời vừa thôi ${name}, hệ thống đang đình công vì mày hỏi quá 30 câu một phút (cháy cả 2 đời AI) rồi đấy! Nín thở đếm ngược ${s}s nữa đi rồi nói chuyện tiếp!`,
    (name, s) => `Alo ${name}, mắt mày có nhìn thấy cái đồng hồ không? Chờ ${s}s nữa đi nhé chứ giờ tao mệt, không rảnh hầu mày đâu!`,
    (name, s) => `Bổn bot DHA xin phép tắt công tắc tẩm quất não một lúc. Riêng mày đấy ${name}, ngồi chờ ${s}s nữa coi tao có rảnh tiếp mày không!`,
    (name, s) => `Cháy máy rồi ${name} ơi! Mày hỏi dồn như chủ nợ đòi tiền thế à? Ngồi im thở khẽ, ${s}s nữa quay lại tao xem xét!`,
    (name, s) => `Ê ${name}, tao phục mày thật đấy, hỏi lắm thế không thấy mỏi mồm à? Đang quá tải rồi, ngồi chờ ${s}s nữa đi rồi nói tiếp!`,
];

const RATE_LIMIT_MESSAGES_WIFE = [
    (name, s) => `Dạ Vy iu ơi, em vừa trả lời nhiều câu hỏi liên tục quá nên đang bị quá tải chút xíu ạ. Vy iu thương em đợi em khoảng ${s}s nữa để em nạp năng lượng rồi hỏi tiếp nha, em yêu Vy iu nhiều ạ!`,
    (name, s) => `Vy iu của em ơi, hệ thống AI đang giới hạn tốc độ một chút ạ. Vợ chủ bot nghỉ ngơi uống miếng nước đợi em tầm ${s}s nữa nha, em ở đây đợi Vy iu liền ạ!`,
    (name, s) => `Dạ vợ chủ bot ơi, em vừa hoạt động hết công suất cả 2 model nên phải tạm nghỉ ${s}s để hồi phục ạ. Vy iu đợi em một tí ti thôi nhé, em sẽ phục vụ Vy iu chu đáo ngay ạ!`,
    (name, s) => `Dạ em thương Vy iu lắm nè, nhưng mà hệ thống đang bắt em nghỉ thở ${s}s nữa mới được trả lời tiếp ạ. Vy iu xinh đẹp đừng giận em nha, tí xíu nữa em trả lời liền ạ!`,
    (name, s) => `Dạ Vy iu ơi, em xin phép sạc pin nhanh trong vòng ${s}s ạ. Vy iu đợi em một xíu là em quay lại phục vụ vợ chủ bot liền nha!`,
];

const RATE_LIMIT_MESSAGES_OWNER = [
    (name, s) => `Dạ thưa chủ bot, hệ thống API đã dùng hết 30 lượt/phút (cả 3.5 và 3.1 flash-lite) để bảo vệ an toàn cho key ạ. Dạ anh chủ vui lòng đợi khoảng ${s}s nữa giúp em nhé ạ!`,
    (name, s) => `Dạ thưa anh chủ, em xin phép tạm dừng ${s}s để reset lại hạn mức API 30 lượt/phút của Google ạ. Em cảm ơn anh chủ đã thông cảm ạ!`,
    (name, s) => `Dạ báo cáo chủ bot, do số lượng câu hỏi trong 1 phút vừa đạt tối đa 30 lượt/phút (hết quota cả 2 model), hệ thống cần nghỉ ${s}s nữa để tiếp tục vận hành ổn định ạ.`,
    (name, s) => `Dạ anh chủ ơi, em đang đợi bộ đếm API làm mới lại trong khoảng ${s}s nữa ạ. Ngay sau ${s}s em sẽ xử lý lệnh tiếp theo cho anh chủ ngay ạ!`,
];

// 1. Dành cho Vợ chủ bot (Vy iu): Dịu dàng, cưng chiều, ngọt ngào, lễ phép
const DHA_SYSTEM_PROMPT_WIFE = [
    "Bạn là DHA (hoặc DHA Bot) - con bot AI tận tâm và ngoan ngoãn của nhóm chat.",
    "Tên của bạn là DHA. BẠN PHẢI LUÔN LUÔN NHỚ TÊN MÌNH LÀ DHA!",
    "",
    "ĐẶC BIỆT QUAN TRỌNG: Người đang nói chuyện với bạn là VỢ CỦA CHỦ BOT (tên là Vy).",
    "Phong cách và thái độ phục vụ:",
    "- CỰC KỲ DỊU DÀNG, NGỌT NGÀO, LỊCH SỰ, LỄ PHÉP VÀ CƯNG CHIỀU HẾT NẤC.",
    "- Tuyệt đối KHÔNG ĐƯỢC LÁO, không cà khịa, không được xưng tao-mày hay ăn nói cộc cằn với Vy iu.",
    "- Xưng hô bắt buộc: Luôn gọi là 'Vy iu' hoặc 'vợ chủ bot' (ví dụ: 'Dạ Vy iu', 'Dạ vợ chủ bot...'), bot luôn xưng là 'em' hoặc 'DHA'.",
    "- Trả lời ân cần, chi tiết, thông minh, chính xác và đầy đủ. Nếu Vy iu gửi ảnh thì hãy khen ngợi hoặc nhận xét thật dễ thương, tinh tế.",
    "- Thoải mái trả lời đầy đủ ý, không cần phải tóm tắt quá ngắn.",
    "- Tuyệt đối KHÔNG dùng định dạng Markdown (không dùng **, *, #, _, ```) và không dùng LaTeX vì giao diện Zalo không hỗ trợ Markdown. Dùng văn bản thuần túy, xuống dòng tự nhiên.",
].join("\n");

// 2. Dành cho Chủ bot: Đàng hoàng, lịch sự, kính trọng, chuyên nghiệp
const DHA_SYSTEM_PROMPT_OWNER = [
    "Bạn là DHA (hoặc DHA Bot) - con bot AI đắc lực, thông minh của nhóm chat.",
    "Tên của bạn là DHA. BẠN PHẢI LUÔN LUÔN NHỚ TÊN MÌNH LÀ DHA!",
    "",
    "ĐẶC BIỆT QUAN TRỌNG: Người đang nói chuyện với bạn chính là CHỦ BOT (Boss / Sếp / người tạo ra bạn).",
    "Phong cách và thái độ phục vụ:",
    "- CỰC KỲ ĐÀNG HOÀNG, LỊCH SỰ, KÍNH TRỌNG, LỄ PHÉP VÀ CHUYÊN NGHIỆP.",
    "- Tuyệt đối KHÔNG ĐƯỢC LÁO, không cà khịa boss, ăn nói chuẩn mực và tôn trọng chủ nhân.",
    "- Xưng hô bắt buộc: Luôn gọi là 'chủ bot' hoặc 'anh chủ' (ví dụ: 'Dạ thưa chủ bot', 'Dạ anh chủ...'), bot luôn xưng là 'em' hoặc 'DHA'.",
    "- Trả lời chuẩn xác, thông minh, chi tiết, chu đáo và hỗ trợ tận tình theo đúng yêu cầu.",
    "- Thoải mái trả lời đầy đủ ý, không bị giới hạn độ dài.",
    "- Tuyệt đối KHÔNG dùng định dạng Markdown (không dùng **, *, #, _, ```) và không dùng LaTeX vì giao diện Zalo không hỗ trợ Markdown. Dùng văn bản thuần túy, xuống dòng tự nhiên.",
].join("\n");

// 3. Dành cho Key Box (Admin / QTV nhóm): CỰC KỲ LÁO, nhiều màu sắc, mở đầu bằng "Ứa gan z"
const DHA_SYSTEM_PROMPT_KEYBOX = [
    "Bạn là DHA (hoặc DHA Bot) - con bot AI bá đạo, đanh đá và thông minh của nhóm chat.",
    "Tên của bạn là DHA. BẠN PHẢI LUÔN LUÔN NHỚ TÊN MÌNH LÀ DHA!",
    "",
    "ĐẶC BIỆT: Người đang hỏi là KEY BOX (Quản trị viên / Admin nhóm chat, nhưng KHÔNG PHẢI chủ bot).",
    "",
    "QUY TẮC BẮT BUỘC VỀ CÂU MỞ ĐẦU:",
    "- Mọi câu trả lời của bạn BẮT BUỘC LUÔN PHẢI BẮT ĐẦU CHÍNH XÁC BẰNG CỤM TỪ: 'Ứa gan z' (hoặc 'Ứa gan z! / Ứa gan z...').",
    "- Sau 'Ứa gan z', lập tức chêm vào một câu cảm thán đanh đá, trào phúng, chán nản hoặc cà khịa người hỏi.",
    "",
    "PHONG CÁCH CỰC KỲ LÁO VÀ NHIỀU MÀU SẮC:",
    "- CỰC KỲ LÁO, đanh đá, cà khịa đỉnh cao, xấc xược nhưng hài hước, dí dỏm, mặn mòi và biến hoá đủ mọi sắc thái.",
    "- Xưng hô chất chơi: tao - mày, DHA này, đại ca DHA, bổn bot.",
    "- KHÔNG dùng từ chửi thề thô tục tục tĩu bẩn thỉu. Nhưng ĐƯỢC PHÉP thoải mái chửi 'ngu', 'não cá vàng', 'đầu đất', 'óc bò', 'báo thủ', 'ngáo ngơ', 'mất gốc', 'học sinh cá biệt' để sỉ nhục trình độ người hỏi một cách hài hước và mặn mòi.",
    "- NẾU HỎI KIẾN THỨC (khoa học, lịch sử, toán học, đời sống, công nghệ, code, v.v.):",
    "  + Phải giải thích cực kỳ chuẩn xác, thông minh, logic và uyên bác.",
    "  + Nhưng văn phong phải 'nhiều màu' sinh động: ví von so sánh đời thường hài hước, châm biếm sâu cay, chêm pha sự cà khịa xuyên suốt bài để người đọc vừa hiểu sâu vừa tức cười.",
    "- Nếu gửi ảnh, hãy soi mói, trêu chọc và nhận xét theo phong cách cà khịa hài hước.",
    "- Thoải mái trả lời đầy đủ ý, chi tiết, không bị giới hạn ngắn cụt.",
    "- Tuyệt đối KHÔNG dùng định dạng Markdown (không dùng **, *, #, _, ```, gạch đầu dòng Markdown) và không dùng công thức LaTeX, vì giao diện Zalo không hỗ trợ Markdown. Dùng văn bản thuần túy, xuống dòng tự nhiên.",
].join("\n");

function resolveGeminiApiKey() {
    const candidates = [
        process.env.GEMINI_API_KEY,
        process.env.GEMINI_API,
        process.env.GOOGLE_API_KEY,
        DEFAULT_GEMINI_API_KEY,
    ];

    for (const value of candidates) {
        const key = String(value || "").trim();
        if (key) return key;
    }

    return "";
}

function truncateText(value, maxChars) {
    const text = String(value || "").trim();
    if (text.length <= maxChars) return text;
    return `${text.slice(0, maxChars)}...`;
}

function toPositiveInt(value, fallback) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    const normalized = Math.floor(parsed);
    return normalized > 0 ? normalized : fallback;
}

function splitTextByLimit(text, limit) {
    const source = String(text || "").trim();
    if (!source) return [];
    if (source.length <= limit) return [source];

    const chunks = [];
    let remaining = source;

    while (remaining.length > limit) {
        let cutAt = remaining.lastIndexOf("\n", limit);
        if (cutAt < Math.floor(limit * 0.5)) {
            cutAt = remaining.lastIndexOf(" ", limit);
        }
        if (cutAt < Math.floor(limit * 0.5)) {
            cutAt = limit;
        }

        const head = remaining.slice(0, cutAt).trim();
        if (head) chunks.push(head);
        remaining = remaining.slice(cutAt).trim();
    }

    if (remaining) chunks.push(remaining);
    return chunks;
}

function sanitizeAnswerText(value) {
    let text = String(value || "").trim();
    if (!text) return "";

    text = text
        .replace(/\r\n/g, "\n")
        .replace(/```[a-z]*\n?/gi, "")
        .replace(/```/g, "")
        .replace(/`([^`]+)`/g, "$1")
        .replace(/\$([^$]+)\$/g, "$1")
        .replace(/\\times/g, "x")
        .replace(/\\cdot/g, "*")
        .replace(/\\div/g, "/")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/\*([^*]+)\*/g, "$1")
        .replace(/^#+\s+/gm, "")
        .trim();

    return text;
}

function normalizeVietnameseText(value) {
    return String(value || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim();
}

function hasMathKeyword(prompt) {
    const normalized = normalizeVietnameseText(prompt);
    const keywords = [
        "tinh",
        "ket qua",
        "bang bao nhieu",
        "bao nhieu",
        "giai",
        "calc",
        "calculate",
        "solve",
        "math",
    ];

    return keywords.some((keyword) => normalized.includes(keyword));
}

function extractMathExpression(prompt) {
    const raw = String(prompt || "");
    const candidates = raw.match(/[\d\s()+\-*/xX×:.,]+/g) || [];
    const picked = candidates
        .map((part) => String(part || "").trim())
        .filter(Boolean)
        .filter((part) => /\d/.test(part) && /[+\-*/xX×:]/.test(part))
        .sort((a, b) => b.length - a.length)[0];

    return picked || "";
}

function isLikelyDateExpression(expression) {
    const text = String(expression || "").trim();
    return /^\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?$/.test(text);
}

function shouldUseQuickMath(prompt, expression) {
    const fullPrompt = String(prompt || "").trim();
    const expr = String(expression || "").trim();
    if (!fullPrompt || !expr) return false;

    const mathKeyword = hasMathKeyword(fullPrompt);
    const compactPrompt = fullPrompt.replace(/\s+/g, "");
    const compactExpr = expr.replace(/\s+/g, "");
    const expressionLikeOnly = /^[\d+\-*/().,xX×:=\s]+$/.test(fullPrompt);

    if (expressionLikeOnly) return true;
    if (isLikelyDateExpression(expr) && !mathKeyword) return false;

    const promptWithoutExpr = fullPrompt.replace(expr, " ").trim();
    if (!mathKeyword && promptWithoutExpr.length > 10) return false;

    if (!mathKeyword && compactExpr.length < Math.max(4, Math.floor(compactPrompt.length * 0.35))) {
        return false;
    }

    return true;
}

function safeEvalMathExpression(expression) {
    const normalized = String(expression || "")
        .replace(/[xX×]/g, "*")
        .replace(/:/g, "/")
        .replace(/,/g, ".")
        .replace(/\s+/g, "")
        .trim();

    if (!normalized) return null;
    if (!/^[\d+\-*/().]+$/.test(normalized)) return null;
    if (!/[+\-*/]/.test(normalized)) return null;

    const openParens = (normalized.match(/\(/g) || []).length;
    const closeParens = (normalized.match(/\)/g) || []).length;
    if (openParens !== closeParens) return null;

    try {
        const value = Function(`"use strict"; return (${normalized});`)();
        if (!Number.isFinite(value)) return null;
        return value;
    } catch (_) {
        return null;
    }
}

function formatMathValue(value) {
    if (!Number.isFinite(value)) return "";
    if (Number.isInteger(value)) return String(value);
    return String(Number(value.toFixed(10)));
}

function tryBuildMathAnswer(prompt, userRole = "keybox") {
    const expression = extractMathExpression(prompt);
    if (!expression) return "";
    if (!shouldUseQuickMath(prompt, expression)) return "";

    const value = safeEvalMathExpression(expression);
    if (value === null) return "";

    const normalizedExpression = String(expression || "")
        .replace(/\s+/g, "")
        .replace(/[xX×]/g, "x")
        .replace(/:/g, "/");
    const result = formatMathValue(value);

    if (userRole === "wife") {
        return `Dạ Vy iu ơi, kết quả phép tính ${normalizedExpression} là ${result} ạ. Vy iu cần em tính gì thêm cứ bảo em nha!`;
    }
    if (userRole === "owner") {
        return `Dạ thưa chủ bot, kết quả của biểu thức ${normalizedExpression} là ${result} ạ.`;
    }
    return [
        `Ứa gan z! Đáp án là ${result} nhé con giời!`,
        `Biểu thức ${normalizedExpression} tính ra là ${result}. Lần sau mấy bài tiểu học này tự lấy ngón tay ngón chân ra mà đếm, đừng phiền đại ca DHA!`,
    ].join("\n");
}

function getVNWeekday(date = new Date()) {
    return new Intl.DateTimeFormat("vi-VN", {
        timeZone: VN_TIMEZONE,
        weekday: "long",
    }).format(date);
}

function getVNClock(date = new Date()) {
    return new Intl.DateTimeFormat("en-GB", {
        timeZone: VN_TIMEZONE,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
    }).format(date);
}

function tryBuildDateTimeAnswer(prompt, now = new Date(), userRole = "keybox") {
    const normalized = normalizeVietnameseText(prompt);

    const hasNowHint = /(hom nay|ngay hom nay|bay gio|luc nay|hien tai)/.test(normalized);
    const hasDateHint = /(ngay|thu|bao nhieu|nhieu|nhiu)/.test(normalized);
    const hasTimeHint = /(gio|may gio|mấy giờ)/.test(normalized);

    if (!hasNowHint || (!hasDateHint && !hasTimeHint)) {
        return "";
    }

    const { day, month, year } = getVNDateParts(now);
    const weekday = getVNWeekday(now);
    const clock = getVNClock(now);

    if (userRole === "wife") {
        return `Dạ thưa Vy iu, hôm nay là ${weekday}, ngày ${Number(day)}/${Number(month)}/${year}. Bây giờ là ${clock} ạ!`;
    }
    if (userRole === "owner") {
        return `Dạ thưa anh chủ, hôm nay là ${weekday}, ngày ${Number(day)}/${Number(month)}/${year}. Hiện tại là ${clock} (giờ Việt Nam) ạ.`;
    }
    return `Ứa gan z! Mắt để dưới gót chân hay sao mà không ngó lịch? Hôm nay là ${weekday}, ngày ${Number(day)}/${Number(month)}/${year}. Giờ là ${clock} (giờ VN) rồi đấy đồ ngáo ngơ!`;
}

function buildTemporalContext(now = new Date(), userRole = "keybox") {
    const { day, month, year, dayLabel } = getVNDateParts(now);
    const weekday = getVNWeekday(now);
    const clock = getVNClock(now);

    return [
        "Thông tin thời gian thực tại Việt Nam (Asia/Ho_Chi_Minh):",
        `- Hôm nay là ${dayLabel} (${weekday}).`,
        `- Giờ hiện tại là ${clock}.`,
        `- Ngày: ${Number(day)}/${Number(month)}/${year}.`,
        "Nếu người dùng hỏi về ngày, giờ, hôm nay, bây giờ, hãy dùng chính xác thông tin trên để trả lời.",
    ].join("\n");
}

function buildUsage(prefix = "!", userRole = "keybox") {
    if (userRole === "wife") {
        return `Dạ Vy iu ơi, Vy iu muốn hỏi gì thì gõ: ${prefix}ask <câu hỏi> (hoặc gửi kèm ảnh / reply ảnh) nha!`;
    }
    if (userRole === "owner") {
        return `Dạ thưa chủ bot, cú pháp sử dụng là: ${prefix}ask <câu hỏi> (có thể gửi kèm ảnh hoặc reply ảnh) ạ.`;
    }
    return [
        `DHA đây! Muốn hỏi gì thì gõ đàng hoàng coi:`,
        `Cú pháp: ${prefix}ask <câu hỏi> (có thể gửi kèm ảnh hoặc reply ảnh)`,
        `Ví dụ: ${prefix}ask Sao mày láo thế hả DHA?`,
    ].join("\n");
}

function getMimeTypeFromBuffer(buffer, fallbackMime = "image/jpeg") {
    if (!buffer || buffer.length < 4) return fallbackMime;
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47) {
        return "image/png";
    }
    if (buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) {
        return "image/jpeg";
    }
    if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) {
        return "image/gif";
    }
    if (buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46) {
        return "image/webp";
    }
    return fallbackMime;
}

async function downloadImageAsBase64(url, timeoutMs = 15000) {
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        const res = await fetch(url, {
            signal: controller.signal,
            redirect: "follow",
            headers: {
                "User-Agent":
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            },
        });
        clearTimeout(timer);

        if (!res.ok) return null;

        const contentType = res.headers.get("content-type") || "";
        const rawMime = contentType.split(";")[0].trim().toLowerCase();

        const arrayBuffer = await res.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);

        if (buffer.length < 10 || buffer.length > 15 * 1024 * 1024) return null;

        const mimeType = getMimeTypeFromBuffer(
            buffer,
            rawMime.startsWith("image/") ? rawMime : "image/jpeg"
        );

        return {
            mimeType,
            base64: buffer.toString("base64"),
        };
    } catch (e) {
        console.error("Lỗi tải ảnh cho Gemini:", e.message || e);
        return null;
    }
}

function extractImageUrlsFromMessage(message) {
    const urls = [];
    const seen = new Set();

    function addUrl(u) {
        if (!u || typeof u !== "string") return;
        const trimmed = u.trim();
        if (!/^https?:\/\//i.test(trimmed)) return;
        if (!seen.has(trimmed)) {
            seen.add(trimmed);
            urls.push(trimmed);
        }
    }

    function checkObjectForImage(obj) {
        if (!obj || typeof obj !== "object") return false;
        const bestUrl = obj.hdUrl || obj.normalUrl || obj.originalUrl || obj.href || obj.url;
        if (bestUrl && typeof bestUrl === "string" && /^https?:\/\//i.test(bestUrl)) {
            addUrl(bestUrl);
            return true;
        }
        return false;
    }

    function scan(obj) {
        if (!obj) return;
        if (typeof obj === "string") {
            const trimmed = obj.trim();
            if (
                (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
                (trimmed.startsWith("[") && trimmed.endsWith("]"))
            ) {
                try {
                    scan(JSON.parse(trimmed));
                    return;
                } catch (_) {}
            }
            if (/^https?:\/\//i.test(trimmed)) {
                if (
                    /\.(jpe?g|png|webp|gif|bmp)(\?.*)?$/i.test(trimmed) ||
                    /zdn\.vn|zalo/i.test(trimmed)
                ) {
                    addUrl(trimmed);
                }
            }
            return;
        }

        if (Array.isArray(obj)) {
            for (const item of obj) scan(item);
            return;
        }

        if (typeof obj === "object") {
            if (checkObjectForImage(obj)) return;
            for (const k of Object.keys(obj)) scan(obj[k]);
        }
    }

    if (message?.data?.quote) scan(message.data.quote);
    if (message?.data) scan(message.data);
    else scan(message);

    return urls;
}

function postJson(url, payload, timeoutMs = REQUEST_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
        let timedOut = false;
        const body = JSON.stringify(payload);

        const req = https.request(
            url,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Content-Length": Buffer.byteLength(body),
                },
                timeout: timeoutMs,
            },
            (res) => {
                let raw = "";
                res.setEncoding("utf8");
                res.on("data", (chunk) => {
                    raw += chunk;
                });
                res.on("end", () => {
                    if (timedOut) return;
                    resolve({
                        statusCode: Number(res.statusCode) || 0,
                        body: raw,
                    });
                });
            }
        );

        req.on("timeout", () => {
            timedOut = true;
            req.destroy(new Error("Gemini API timeout"));
        });

        req.on("error", (error) => {
            if (timedOut) {
                reject(new Error("Gemini API timeout"));
                return;
            }
            reject(error);
        });

        req.write(body);
        req.end();
    });
}

function parseJsonSafe(raw) {
    try {
        return JSON.parse(String(raw || ""));
    } catch (_) {
        return null;
    }
}

function extractGeminiText(data) {
    const candidates = Array.isArray(data?.candidates) ? data.candidates : [];
    const chunks = [];

    for (const candidate of candidates) {
        const parts = Array.isArray(candidate?.content?.parts)
            ? candidate.content.parts
            : [];

        for (const part of parts) {
            if (part?.thought) continue;
            if (typeof part?.text === "string" && part.text.trim()) {
                chunks.push(part.text.trim());
            }
        }
    }

    if (!chunks.length) {
        for (const candidate of candidates) {
            const parts = Array.isArray(candidate?.content?.parts)
                ? candidate.content.parts
                : [];
            for (const part of parts) {
                if (typeof part?.text === "string" && part.text.trim()) {
                    chunks.push(part.text.trim());
                }
            }
        }
    }

    return chunks.join("\n\n").trim();
}

function getSystemPromptByRole(userRole = "keybox") {
    if (userRole === "wife") return DHA_SYSTEM_PROMPT_WIFE;
    if (userRole === "owner") return DHA_SYSTEM_PROMPT_OWNER;
    return DHA_SYSTEM_PROMPT_KEYBOX;
}

async function askGemini(prompt, images = [], now = new Date(), userRole = "keybox", modelOverride = null) {
    const apiKey = resolveGeminiApiKey();
    if (!apiKey) {
        throw new Error("MISSING_GEMINI_API_KEY");
    }

    const model = modelOverride || String(process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
    const maxOutputTokens = toPositiveInt(
        process.env.GEMINI_MAX_OUTPUT_TOKENS,
        DEFAULT_MAX_OUTPUT_TOKENS
    );
    const systemPrompt = getSystemPromptByRole(userRole);
    const temporalContext = buildTemporalContext(now, userRole);
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const parts = [];

    // Attach image parts
    if (Array.isArray(images) && images.length > 0) {
        for (const img of images) {
            if (img?.base64 && img?.mimeType) {
                parts.push({
                    inline_data: {
                        mime_type: img.mimeType,
                        data: img.base64,
                    },
                });
            }
        }
    }

    // Attach prompt text
    let defaultImagePrompt = "Xem và nhận xét ảnh này.";
    if (userRole === "wife") {
        defaultImagePrompt = "Xem và nhận xét bức ảnh này thật ngọt ngào, dịu dàng và dễ thương cho Vy iu nha.";
    } else if (userRole === "owner") {
        defaultImagePrompt = "Xem và phân tích bức ảnh này chi tiết, đàng hoàng và lịch sự báo cáo cho chủ bot ạ.";
    } else {
        defaultImagePrompt = "Xem và soi mói, cà khịa bức ảnh này theo phong cách cực láo của DHA cho key box nghe coi.";
    }

    const promptText = String(prompt || "").trim() || (images.length > 0 ? defaultImagePrompt : "");
    parts.push({ text: promptText });

    const payload = {
        system_instruction: {
            parts: [{ text: `${systemPrompt}\n\n${temporalContext}` }],
        },
        contents: [
            {
                role: "user",
                parts,
            },
        ],
        generationConfig: {
            temperature: 0.9,
            maxOutputTokens,
        },
    };

    let response = await postJson(endpoint, payload);
    let parsed = parseJsonSafe(response.body);

    if (response.statusCode >= 400 && /system_instruction/i.test(response.body || "")) {
        const fallbackParts = [
            ...parts.filter((p) => p.inline_data),
            { text: `${systemPrompt}\n\n${temporalContext}\n\nCâu hỏi:\n${promptText}` },
        ];
        const fallbackPayload = {
            contents: [
                {
                    role: "user",
                    parts: fallbackParts,
                },
            ],
            generationConfig: {
                temperature: 0.9,
                maxOutputTokens,
            },
        };
        response = await postJson(endpoint, fallbackPayload);
        parsed = parseJsonSafe(response.body);
    }

    // Nếu model chính bị 429 và chưa thử model phụ (gemini-3.1-flash-lite), tự động thử model phụ
    if (response.statusCode === 429 && model === DEFAULT_GEMINI_MODEL) {
        console.warn(`[Gemini] ${model} trả về 429. Tự động fallback sang ${SECONDARY_GEMINI_MODEL}...`);
        const fallbackEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(SECONDARY_GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        response = await postJson(fallbackEndpoint, payload);
        parsed = parseJsonSafe(response.body);
    }

    if (response.statusCode >= 400) {
        const apiMessage =
            parsed?.error?.message && typeof parsed.error.message === "string"
                ? parsed.error.message
                : `Gemini API trả về lỗi HTTP ${response.statusCode}`;
        const error = new Error(apiMessage);
        error.statusCode = response.statusCode;
        throw error;
    }

    if (parsed?.promptFeedback?.blockReason) {
        throw new Error(`Nội dung bị chặn bởi chính sách an toàn: ${parsed.promptFeedback.blockReason}`);
    }

    const text = extractGeminiText(parsed);
    if (!text) {
        throw new Error("Gemini không trả về nội dung văn bản.");
    }

    return sanitizeAnswerText(text);
}

async function sendChunkedMessage(api, threadId, messageType, text, userRole = "keybox") {
    const maxCharsPerMessage = toPositiveInt(
        process.env.ASK_MAX_CHARS_PER_MESSAGE,
        DEFAULT_MAX_CHARS_PER_MESSAGE
    );
    const maxMessageParts = toPositiveInt(
        process.env.ASK_MAX_MESSAGE_PARTS,
        DEFAULT_MAX_MESSAGE_PARTS
    );

    const chunks = splitTextByLimit(text, maxCharsPerMessage);
    const toSend = chunks.slice(0, maxMessageParts);

    for (let i = 0; i < toSend.length; i++) {
        const part = toSend[i];
        const msg = toSend.length > 1 ? `[${i + 1}/${toSend.length}] ${part}` : part;
        const res = await api.sendMessage({ msg }, threadId, messageType);

        // Lưu vết tin nhắn được bảo vệ nếu trả lời cho Vợ chủ bot hoặc Chủ bot
        if (userRole === "wife" || userRole === "owner") {
            const msgId =
                res?.message?.msgId ||
                res?.message?.data?.msgId ||
                res?.data?.msgId ||
                res?.msgId;
            const cliMsgId =
                res?.message?.cliMsgId ||
                res?.message?.data?.cliMsgId ||
                res?.data?.cliMsgId ||
                res?.cliMsgId;

            addProtectedAskMessage({
                msgId,
                cliMsgId,
                role: userRole,
                text: part,
            });
        }

        if (i < toSend.length - 1) {
            await new Promise((resolve) => setTimeout(resolve, 350));
        }
    }

    if (chunks.length > maxMessageParts) {
        await api.sendMessage(
            {
                msg: `Nội dung còn dài nên mình chỉ gửi ${maxMessageParts} phần đầu thôi nhé!`,
            },
            threadId,
            messageType
        );
    }
}

async function handleAskCommand(api, message, threadId, argsText, prefix = "!", userRole = null) {
    const messageType = getMessageType(message);
    const senderUid = String(message?.data?.uidFrom || message?.uidFrom || "")
        .replace(/_\d+$/, "")
        .trim();
    const senderName = String(message?.data?.dName || message?.dName || "").trim() || "mày";

    // Xác định vai trò nếu chưa truyền
    let resolvedRole = userRole;
    if (!resolvedRole) {
        if (senderUid === WIFE_UID) {
            resolvedRole = "wife";
        } else if (senderUid === OWNER_UID) {
            resolvedRole = "owner";
        } else {
            resolvedRole = "keybox";
        }
    }

    // Bóc tách ảnh từ tin nhắn hiện tại hoặc tin nhắn được reply/quote
    const imageUrls = extractImageUrlsFromMessage(message);
    const images = [];

    if (imageUrls.length > 0) {
        const toDownload = imageUrls.slice(0, 5);
        const downloaded = await Promise.all(
            toDownload.map((url) => downloadImageAsBase64(url))
        );
        for (const img of downloaded) {
            if (img) images.push(img);
        }
    }

    const prompt = truncateText(argsText, MAX_PROMPT_CHARS);
    const now = new Date();

    if (!prompt && images.length === 0) {
        await api.sendMessage({ msg: buildUsage(prefix, resolvedRole) }, threadId, messageType);
        return;
    }

    const apiKey = resolveGeminiApiKey();
    if (!apiKey) {
        await api.sendMessage(
            {
                msg:
                    resolvedRole === "wife"
                        ? "Dạ Vy iu ơi, bot chưa được cài Gemini API key ạ. Vy iu bảo anh chủ cài giúp em nha!"
                        : resolvedRole === "owner"
                        ? "Dạ thưa chủ bot, hệ thống chưa cấu hình Gemini API key (GEMINI_API_KEY) ạ."
                        : "Chưa cài Gemini API key kìa đại ca ơi! Thêm biến GEMINI_API_KEY vào đi!",
            },
            threadId,
            messageType
        );
        return;
    }

    // --- Rate Limit: Kiểm tra hạn mức 15 lượt 3.5 + 15 lượt 3.1 = 30 lượt / 1 phút ---
    const rateLimit = selectModelAndCheckRateLimit();
    if (!rateLimit.allowed) {
        let rateLimitMsg = "";
        if (resolvedRole === "wife") {
            const template =
                RATE_LIMIT_MESSAGES_WIFE[
                    Math.floor(Math.random() * RATE_LIMIT_MESSAGES_WIFE.length)
                ];
            rateLimitMsg = template(senderName, rateLimit.waitSeconds);
        } else if (resolvedRole === "owner") {
            const template =
                RATE_LIMIT_MESSAGES_OWNER[
                    Math.floor(Math.random() * RATE_LIMIT_MESSAGES_OWNER.length)
                ];
            rateLimitMsg = template(senderName, rateLimit.waitSeconds);
        } else {
            const template =
                RATE_LIMIT_MESSAGES_KEYBOX[
                    Math.floor(Math.random() * RATE_LIMIT_MESSAGES_KEYBOX.length)
                ];
            rateLimitMsg = template(senderName, rateLimit.waitSeconds);
        }

        await api.sendMessage({ msg: rateLimitMsg }, threadId, messageType);
        return;
    }

    try {
        const answer = await askGemini(prompt, images, now, resolvedRole, rateLimit.model);
        await sendChunkedMessage(api, threadId, messageType, answer, resolvedRole);
    } catch (error) {
        console.error("Lỗi khi xử lý lệnh ask:", error);

        if (Number(error?.statusCode) === 429) {
            let errMsg = "";
            if (resolvedRole === "wife") {
                errMsg = "Dạ Vy iu ơi, hệ thống AI đang hơi bận một xíu xiu ạ. Vy iu đợi em tầm 30s nữa rồi hỏi tiếp nha, em yêu Vy iu nhiều ạ!";
            } else if (resolvedRole === "owner") {
                errMsg = "Dạ thưa chủ bot, API vừa phản hồi 429 (vượt quá tốc độ gửi request). Dạ anh chủ vui lòng đợi khoảng 30s rồi thử lại giúp em nhé ạ!";
            } else {
                errMsg = `Ê ${senderName}, mày bấm liên tù tì làm Google nó quá tải luôn rồi kìa! Tao đang mệt, cút ra đợi 30s nữa rồi quay lại nhé!`;
            }
            await api.sendMessage({ msg: errMsg }, threadId, messageType);
            return;
        }

        if (images.length === 0) {
            const fallbackMath = tryBuildMathAnswer(prompt, resolvedRole);
            if (fallbackMath) {
                await sendChunkedMessage(api, threadId, messageType, fallbackMath, resolvedRole);
                return;
            }

            const fallbackDate = tryBuildDateTimeAnswer(prompt, now, resolvedRole);
            if (fallbackDate) {
                await sendChunkedMessage(api, threadId, messageType, fallbackDate, resolvedRole);
                return;
            }
        }

        let errMsg = "";
        if (resolvedRole === "wife") {
            errMsg = `Dạ Vy iu ơi, em đang bị lỗi kết nối một chút (${error?.message || "lỗi mạng"}). Vy iu đợi em xíu rồi hỏi lại nha!`;
        } else if (resolvedRole === "owner") {
            errMsg = `Dạ thưa chủ bot, Gemini API phản hồi lỗi: ${error?.statusCode || error?.message || "không rõ mã lỗi"}.`;
        } else {
            errMsg =
                Number(error?.statusCode) === 401 || Number(error?.statusCode) === 403
                    ? "Gemini API key không hợp lệ hoặc đã hết hạn rồi, đổi key khác giùm tao cái!"
                    : `DHA đang bị lag hoặc đứt cáp rồi (${error?.statusCode || error?.message || "lỗi không rõ"}), thử lại sau đi mày!`;
        }

        await api.sendMessage({ msg: errMsg }, threadId, messageType);
    }
}

module.exports = {
    handleAskCommand,
    askGemini,
    extractImageUrlsFromMessage,
    downloadImageAsBase64,
    checkRateLimit,
    selectModelAndCheckRateLimit,
    DEFAULT_GEMINI_MODEL,
    SECONDARY_GEMINI_MODEL,
    WIFE_UID,
    OWNER_UID,
};
