const { getMessageType, sendMessage } = require("../utils/commonHelpers");
const { isProtectedAskMessage, WIFE_UID, OWNER_UID } = require("../runtime/protectedAskStore");

/**
 * Lệnh !xoatn - Xoá tin nhắn được reply/quote
 */
async function handleXoaTnCommand(api, message, threadId, prefix = "!") {
    const messageType = getMessageType(message);
    const quote = message?.data?.quote;

    if (!quote || typeof quote !== "object") {
        await sendMessage(
            api,
            { msg: `Hãy trả lời (reply) vào tin nhắn cần xoá rồi gõ \`${prefix}xoatn\`.` },
            threadId,
            messageType
        );
        return;
    }

    const callerUid = String(message?.data?.uidFrom || message?.uidFrom || "").replace(/_\d+$/, "").trim();
    const callerName = String(message?.data?.dName || message?.dName || "").trim() || "mày";

    // 1. Kiểm tra xem tin nhắn bị quote có phải là câu trả lời hoặc tin nhắn của Vợ chủ bot / Chủ bot không
    const protection = isProtectedAskMessage(quote);

    // Nếu người thực hiện xoá KHÔNG PHẢI là chủ bot hoặc vợ chủ bot, và tin nhắn được bảo vệ:
    if (protection.protected && callerUid !== WIFE_UID && callerUid !== OWNER_UID) {
        const mentionText = `@${callerName}`;
        const targetLabel = protection.target; // "vợ chủ bot" hoặc "chủ bot"

        const roastMessages = [
            (tag, target) => `Ê ${tag}, gan to bằng trời hay sao mà dám mon men đòi xoá tin nhắn của ${target}? Tuổi gì đụng vào, cất ngay cái tay táy máy đi nhé!`,
            (tag, target) => `Ảo tưởng sức mạnh vừa thôi ${tag}! Câu trả lời dành riêng cho ${target} mà mày cũng đòi xoá à? Không có cửa đâu cưng, né ra cho người ta nói chuyện!`,
            (tag, target) => `${tag} tính làm loạn trong cái nhóm này hay gì? Tin nhắn của ${target} là vùng cấm địa, đụng vào một cái là tao bẻ tay bây giờ!`,
            (tag, target) => `Nhìn mặt mày là thấy nghi rồi nha ${tag}! Đang yên đang lành nhảy vào đòi xoá câu trả lời của ${target}, tính phi tang chứng cứ hay gì? Mơ đi diễm!`,
            (tag, target) => `Ê ${tag}, rảnh rỗi quá thì đi kiếm việc gì có ích mà làm đi, chứ câu trả lời của ${target} mày không có quyền chạm vào đâu nhé! Bớt táy máy!`,
            (tag, target) => `Tưởng ai hoá ra là ${tag}. Tay nhanh hơn não rồi đấy em ơi, tin nhắn của ${target} được bảo vệ cấp tối cao, tuổi gì mà đòi xoá ở đây!`,
            (tag, target) => `Bổn bot từ chối lệnh của ${tag} nhé! Ai cho mày cái quyền dám xoá câu trả lời của ${target} hả? Về nhà luyện thêm đi rồi hẵng quay lại!`,
            (tag, target) => `Ngoan ngoãn khoanh tay đứng qua một bên đi ${tag}! Tin nhắn của ${target} quý giá thế này mà mày dám đòi xoá à? Bớt nghịch dại nghe chưa!`,
        ];

        const template = roastMessages[Math.floor(Math.random() * roastMessages.length)];
        const chosenMsg = template(mentionText, targetLabel);
        const mentions = [
            {
                pos: chosenMsg.indexOf(mentionText),
                len: mentionText.length,
                uid: callerUid,
            },
        ];

        await api.sendMessage({ msg: chosenMsg, mentions }, threadId, messageType);

        // Xoá tin nhắn lệnh !xoatn của thằng đó để răn đe
        const cmdMsgId = String(message?.data?.msgId || "").trim();
        const cmdCliMsgId = String(message?.data?.cliMsgId || cmdMsgId || Date.now()).trim();
        if (cmdMsgId) {
            if (typeof api.undo === "function") {
                await api.undo({ msgId: cmdMsgId, cliMsgId: cmdCliMsgId }, threadId, message.type).catch(() => {});
            }
            await api.deleteMessage(
                { threadId, type: 1, data: { cliMsgId: cmdCliMsgId, msgId: cmdMsgId, uidFrom: callerUid } },
                false
            ).catch(() => {});
        }
        return;
    }

    const msgId = String(quote.msgId || quote.globalMsgId || "").trim();
    const cliMsgId = String(quote.cliMsgId || quote.qmsgCliId || msgId || Date.now()).trim();
    const ownerId = String(quote.ownerId || quote.uidFrom || "").trim();

    if (!msgId) {
        await sendMessage(
            api,
            { msg: "Không tìm thấy thông tin tin nhắn cần xoá." },
            threadId,
            messageType
        );
        return;
    }

    try {
        // 1. Thu hồi / Xoá tin nhắn được reply
        if (typeof api.undo === "function") {
            await api.undo({ msgId, cliMsgId }, threadId, message.type).catch(() => {});
        }
        await api.deleteMessage(
            { threadId, type: 1, data: { cliMsgId, msgId, uidFrom: ownerId } },
            false
        ).catch(() => {});

        // 2. Xoá luôn tin nhắn lệnh !xoatn vừa gõ để sạch chat
        const cmdMsgId = String(message?.data?.msgId || "").trim();
        const cmdCliMsgId = String(message?.data?.cliMsgId || cmdMsgId || Date.now()).trim();
        const cmdUserId = String(message?.data?.uidFrom || "").trim();
        if (cmdMsgId) {
            if (typeof api.undo === "function") {
                await api.undo({ msgId: cmdMsgId, cliMsgId: cmdCliMsgId }, threadId, message.type).catch(() => {});
            }
            await api.deleteMessage(
                { threadId, type: 1, data: { cliMsgId: cmdCliMsgId, msgId: cmdMsgId, uidFrom: cmdUserId } },
                false
            ).catch(() => {});
        }
    } catch (error) {
        console.error("[xoatn] Lỗi khi xoá tin nhắn:", error);
    }
}

module.exports = {
    handleXoaTnCommand,
};
