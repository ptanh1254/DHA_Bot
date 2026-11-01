/**
 * In-memory store of message IDs and snippets sent by DHA Bot
 * for Wife (Vy iu) and Owner (Chủ bot) questions.
 */
const WIFE_UID = "2721266574503736929";
const OWNER_UID = "7678683608712964658";

const protectedMessages = new Map();
const MAX_STORE = 1000;
const TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function pruneStore() {
    const now = Date.now();
    for (const [key, value] of protectedMessages.entries()) {
        if (now - value.timestamp > TTL_MS) {
            protectedMessages.delete(key);
        }
    }
    if (protectedMessages.size > MAX_STORE) {
        const excess = protectedMessages.size - MAX_STORE;
        let count = 0;
        for (const key of protectedMessages.keys()) {
            protectedMessages.delete(key);
            count++;
            if (count >= excess) break;
        }
    }
}

function addProtectedAskMessage({ msgId, cliMsgId, globalMsgId, role, text }) {
    pruneStore();
    const now = Date.now();
    const entry = {
        role,
        timestamp: now,
        textSnippet: text ? String(text).slice(0, 100).toLowerCase().trim() : "",
    };

    if (msgId) protectedMessages.set(String(msgId).trim(), entry);
    if (cliMsgId) protectedMessages.set(String(cliMsgId).trim(), entry);
    if (globalMsgId) protectedMessages.set(String(globalMsgId).trim(), entry);
}

function isProtectedAskMessage(quote) {
    if (!quote || typeof quote !== "object") return { protected: false };

    // 1. Quoted message is sent directly by Wife or Owner
    const ownerId = String(quote.ownerId || quote.uidFrom || "").replace(/_\d+$/, "").trim();
    if (ownerId === WIFE_UID) {
        return { protected: true, target: "vợ chủ bot", role: "wife" };
    }
    if (ownerId === OWNER_UID) {
        return { protected: true, target: "chủ bot", role: "owner" };
    }

    // 2. Check by message IDs
    const msgId = String(quote.msgId || quote.globalMsgId || "").trim();
    const cliMsgId = String(quote.cliMsgId || quote.qmsgCliId || "").trim();

    if (msgId && protectedMessages.has(msgId)) {
        const item = protectedMessages.get(msgId);
        return {
            protected: true,
            target: item.role === "wife" ? "vợ chủ bot" : "chủ bot",
            role: item.role,
        };
    }

    if (cliMsgId && protectedMessages.has(cliMsgId)) {
        const item = protectedMessages.get(cliMsgId);
        return {
            protected: true,
            target: item.role === "wife" ? "vợ chủ bot" : "chủ bot",
            role: item.role,
        };
    }

    // 3. Check by content in quote.msg
    const quoteMsg = String(quote.msg || "").toLowerCase();
    if (quoteMsg) {
        if (
            quoteMsg.includes("vy iu") ||
            quoteMsg.includes("vợ chủ bot") ||
            quoteMsg.includes("vo chu bot")
        ) {
            return { protected: true, target: "vợ chủ bot", role: "wife" };
        }
        if (
            quoteMsg.includes("dạ thưa chủ bot") ||
            quoteMsg.includes("thưa chủ bot") ||
            quoteMsg.includes("dạ anh chủ") ||
            quoteMsg.includes("thưa anh chủ")
        ) {
            return { protected: true, target: "chủ bot", role: "owner" };
        }

        // Compare text snippet against stored items
        for (const [key, value] of protectedMessages.entries()) {
            if (value.textSnippet && quoteMsg.includes(value.textSnippet)) {
                return {
                    protected: true,
                    target: value.role === "wife" ? "vợ chủ bot" : "chủ bot",
                    role: value.role,
                };
            }
        }
    }

    return { protected: false };
}

module.exports = {
    addProtectedAskMessage,
    isProtectedAskMessage,
    WIFE_UID,
    OWNER_UID,
};
