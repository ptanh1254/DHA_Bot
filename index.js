const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, ".env") });
const mongoose = require("mongoose");
const { Zalo } = require("zca-js");

const { loadConfig } = require("./src/config/loadConfig");
const { loadCookie } = require("./src/auth/loadCookie");
const { User } = require("./src/db/userModel");
const { UserNote } = require("./src/db/userNoteModel");
const { GroupSetting } = require("./src/db/groupSettingModel");
const { MutedMember } = require("./src/db/mutedMemberModel");
const { GroupKeyMember } = require("./src/db/groupKeyMemberModel");
const { CommandViolation } = require("./src/db/commandViolationModel");
const { KickHistory } = require("./src/db/kickHistoryModel");
const { imageMetadataGetter } = require("./src/media/imageMetadataGetter");
const { handleHelloCommand } = require("./src/commands/hello");
const { handleHelpCommand } = require("./src/commands/help");
const { handleThongTinCommand } = require("./src/commands/thongtin");
const { handleCheckTTCommand } = require("./src/commands/checktt");
const { handleCheckCommand } = require("./src/commands/check");
const { handleCheckIngameCommand } = require("./src/commands/checkingame");
const { handleIngameCommand } = require("./src/commands/ingame");
const { handleRemoveIngameCommand } = require("./src/commands/removeingame");
const { handlePreventRecallCommand } = require("./src/commands/chongthuhoi");
const { handleNoteCommand, handleXoaNoteCommand } = require("./src/commands/note");
const { handleKickCommand } = require("./src/commands/kick");
const { handleMuteCommand } = require("./src/commands/mute");
const { handleUnmuteCommand } = require("./src/commands/unmute");
const { handleCamNoiBayCommand } = require("./src/commands/camnoibay");
const { handleAutoKickCommand } = require("./src/commands/autokick");
const { handleAutoKickListCommand } = require("./src/commands/autokicklist");
const { handleAutoKickRemoveCommand } = require("./src/commands/autokickremove");
const { handleAddQTVCommand } = require("./src/commands/addbqt");
const { handleRemoveQTVCommand } = require("./src/commands/removeqtv");
const { handleXepHangChatCommand } = require("./src/commands/xephangchat");
const { handleResetChatCommand } = require("./src/commands/resetchat");
const { handleAFKCommand } = require("./src/commands/afk");
const { handleLoveCommand } = require("./src/commands/love");
const { handleAskCommand } = require("./src/commands/ask");
const { handleNghiepCommand } = require("./src/commands/nghiep");
const {
    handleTimCommand,
    handleLikeCommand,
    handleHahaCommand,
    handleWowCommand,
    handleKhocCommand,
    handlePhanNoCommand,
} = require("./src/commands/timso");
const { handleAliasCommand } = require("./src/commands/alias");
const { handleThiepCuoiCommand } = require("./src/commands/thiepcuoi");
const { handleRandomCommand } = require("./src/commands/random");
const { handleFindCommand } = require("./src/commands/find");
const { handleImlangCommand } = require("./src/commands/imlang");
const { handleXoaQrCommand } = require("./src/commands/xoaqr");
const { handleXoaTnCommand } = require("./src/commands/xoatn");
const { handleProtectedOwnerCommand } = require("./src/commands/protectedOwner");

const { createMessageHandler } = require("./src/bot/createMessageHandler");
const { createGroupEventHandler } = require("./src/bot/createGroupEventHandler");
const { createKickIntentStore } = require("./src/runtime/kickIntentStore");
const { createMessageStore } = require("./src/runtime/messageStore");
const { createWeekendRaceReminder } = require("./src/runtime/weekendRaceReminder");
const { getVNDateParts } = require("./src/utils/vnTime");
const { startWebServer, broadcastChatMessage } = require("./src/web/server");
const { loadAliases } = require("./src/runtime/aliasManager");
const { loadBotResponses } = require("./src/runtime/botResponseManager");

console.log("=== BOT DANG KHOI DONG ===");
const config = loadConfig();

function isCannotSendFromSelfError(error) {
    const code = Number(error?.code);
    if (code === 123) return true;

    const message = String(error?.message || "").toLowerCase();
    return (
        message.includes("không thể nhắn tin nhắn từ bạn") ||
        message.includes("khong the nhan tin nhan tu ban")
    );
}

function patchApiSendMessage(api) {
    if (!api || typeof api.sendMessage !== "function" || api.__sendMessagePatched) {
        return;
    }

    const rawSendMessage = api.sendMessage.bind(api);
    Object.defineProperty(api, "__sendMessagePatched", {
        value: true,
        enumerable: false,
        writable: false,
        configurable: false,
    });

    api.sendMessage = async (message, threadId, type) => {
        const resolvedThreadId = String(threadId || "").trim();
        if (!resolvedThreadId || resolvedThreadId === "0") {
            throw new Error("Invalid threadId for sendMessage");
        }

        const candidates = [];
        if (type !== undefined && type !== null && String(type).trim() !== "") {
            candidates.push(type);
        }
        // Retry common thread types when upstream throws code 123.
        candidates.push(1, 0, 2, undefined);

        const seen = new Set();
        let lastError = null;

        for (const candidate of candidates) {
            const key = `${typeof candidate}:${String(candidate)}`;
            if (seen.has(key)) continue;
            seen.add(key);

            try {
                if (candidate === undefined) {
                    return await rawSendMessage(message, resolvedThreadId);
                }
                return await rawSendMessage(message, resolvedThreadId, candidate);
            } catch (error) {
                lastError = error;
                if (!isCannotSendFromSelfError(error)) {
                    throw error;
                }
                console.warn(
                    `[sendMessage-retry] code=123 threadId=${resolvedThreadId} type=${String(
                        candidate
                    )} retry...`
                );
            }
        }

        throw lastError || new Error("Khong gui duoc tin nhan.");
    };
}

const zalo = new Zalo({
    selfListen: true,
    checkUpdate: false,
    logging: false,
    imageMetadataGetter,
});

async function startBot() {
    try {
        console.log("🤖 [BOT] Khởi động bot...");
        console.log("Đang kết nối MongoDB...");
        await mongoose.connect(process.env.MONGO_URI, {
            maxPoolSize: 15,
            minPoolSize: 2,
            serverSelectionTimeoutMS: 10000,
            socketTimeoutMS: 45000,
        });
        
        console.log("Đang khởi tạo Web Server và Database cache...");
        console.log("Đang khởi tạo Database cache...");
        await loadAliases();
        await loadBotResponses();
        
        const now = new Date();
        const vnParts = getVNDateParts(now);
        const backfillResult = await User.collection.updateMany(
            {
                $or: [
                    { totalMsgCount: { $exists: false } },
                    { totalMsgCount: null },
                ],
            },
            [
                {
                    $set: {
                        totalMsgCount: { $ifNull: ["$msgCount", 0] },
                    },
                },
            ]
        );
        console.log(
            `Backfill totalMsgCount xong: ${backfillResult.modifiedCount || 0} bản ghi`
        );
        const backfillPeriodResult = await User.collection.updateMany(
            {
                $or: [
                    { dailyMsgCount: { $exists: false } },
                    { monthlyMsgCount: { $exists: false } },
                    { dayKey: { $exists: false } },
                    { monthKey: { $exists: false } },
                ],
            },
            [
                {
                    $set: {
                        dailyMsgCount: { $ifNull: ["$dailyMsgCount", { $ifNull: ["$msgCount", 0] }] },
                        monthlyMsgCount: {
                            $ifNull: ["$monthlyMsgCount", { $ifNull: ["$msgCount", 0] }],
                        },
                        dayKey: { $ifNull: ["$dayKey", vnParts.dayKey] },
                        monthKey: { $ifNull: ["$monthKey", vnParts.monthKey] },
                    },
                },
            ]
        );
        console.log(
            `Backfill bộ đếm ngày/tháng xong: ${backfillPeriodResult.modifiedCount || 0} bản ghi`
        );

        const imei = process.env.ZALO_IMEI;
        const userAgent = process.env.ZALO_USER_AGENT;
        if (!imei || !userAgent) {
            throw new Error("Thieu ZALO_IMEI hoac ZALO_USER_AGENT trong .env");
        }

        const cookie = loadCookie();

        console.log("Đang đăng nhập Zalo bằng cookie...");
        const api = await zalo.login({
            cookie,
            imei,
            userAgent,
        });
        patchApiSendMessage(api);

        const accountInfo = await api.fetchAccountInfo().catch(() => null);
        const botUserId = String(accountInfo?.userId || "").replace(/_0$/, "").trim();
        if (botUserId) {
            console.log(`Bot UID: ${botUserId}`);
        }
        const prefix = (config.PREFIX || "!").trim();
        const kickIntentStore = createKickIntentStore();
        const messageStore = createMessageStore(1000, 5 * 60 * 1000); // Store last 1000 messages for 5 minutes
        const commands = {
            helpCommand: `${prefix}help`.toLowerCase(),
            helloCommand: `${prefix}hello`.toLowerCase(),
            thongTinCommand: `${prefix}thongtin`.toLowerCase(),
            checkTTCommand: `${prefix}checktt`.toLowerCase(),
            checkCommand: `${prefix}check`.toLowerCase(),
            checkIngameCommand: `${prefix}checkingame`.toLowerCase(),
            ingameCommand: `${prefix}ingame`.toLowerCase(),
            removeIngameCommand: `${prefix}xoaingame`.toLowerCase(),
            preventRecallCommand: `${prefix}chongthuhoi`.toLowerCase(),
            noteCommand: `${prefix}note`.toLowerCase(),
            xoaNoteCommand: `${prefix}xoanote`.toLowerCase(),
            kickCommand: `${prefix}dapbaymau`.toLowerCase(),
            kickAliasCommand: `${prefix}kick`.toLowerCase(),
            muteCommand: `${prefix}mute`.toLowerCase(),
            unmuteCommand: `${prefix}unmute`.toLowerCase(),
            camNoiBayCommand: `${prefix}camnoibay`.toLowerCase(),
            autoKickCommand: `${prefix}autokick`.toLowerCase(),
            autoKickListCommand: `${prefix}autokicklist`.toLowerCase(),
            autoKickRemoveCommand: `${prefix}autokickremove`.toLowerCase(),
            goAutoKickCommand: `${prefix}goautokick`.toLowerCase(),
            addBQTCommand: `${prefix}addqtv`.toLowerCase(),
            addQTVCommand: `${prefix}addqtv`.toLowerCase(),
            removeQTVCommand: `${prefix}removeqtv`.toLowerCase(),
            removeQTVAliasCommand: `${prefix}rmqtv`.toLowerCase(),
            xepHangDayCommand: `${prefix}xhchat`.toLowerCase(),
            xepHangWeekCommand: `${prefix}xhchattuan`.toLowerCase(),
            xepHangMonthCommand: `${prefix}xhchatthang`.toLowerCase(),
            xepHangTotalCommand: `${prefix}xhchattong`.toLowerCase(),
            resetChatCommand: `${prefix}rschat`.toLowerCase(),
            afkCommand: `${prefix}afk`.toLowerCase(),
            loveCommand: `${prefix}love`.toLowerCase(),
            askCommand: `${prefix}ask`.toLowerCase(),
            nghiepCommand: `${prefix}nghiep`.toLowerCase(),
            timCommand: `${prefix}tim`.toLowerCase(),
            likeCommand: `${prefix}like`.toLowerCase(),
            hahaCommand: `${prefix}haha`.toLowerCase(),
            wowCommand: `${prefix}wow`.toLowerCase(),
            khocCommand: `${prefix}khoc`.toLowerCase(),
            phanNoCommand: `${prefix}phanno`.toLowerCase(),
            thiepCuoiCommand: `${prefix}thiepcuoi`.toLowerCase(),
            randomCommand: `${prefix}random`.toLowerCase(),
            findCommand: `${prefix}find`.toLowerCase(),
            aliasCommand: `${prefix}alias`.toLowerCase(),
            imlangCommand: `${prefix}imlang`.toLowerCase(),
            xoaQrCommand: `${prefix}xoaqr`.toLowerCase(),
            xoaTnCommand: `${prefix}xoatn`.toLowerCase(),
            ownerCommand: `${prefix}owner`.toLowerCase(),
            addOwnerCommand: `${prefix}addowner`.toLowerCase(),
            delOwnerCommand: `${prefix}delowner`.toLowerCase(),
            addTimCommand: `${prefix}addtim`.toLowerCase(),
            delTimCommand: `${prefix}deltim`.toLowerCase(),
            handleHelp: (api, message, threadId) =>
                handleHelpCommand(api, message, threadId, prefix),
            handleAlias: (api, message, threadId, argsText, userId, isSuperAdminUser) =>
                handleAliasCommand(api, message, threadId, argsText, userId, isSuperAdminUser),
            handleHello: (api, message, threadId, argsText) =>
                handleHelloCommand(api, message, threadId, GroupSetting, argsText, prefix),
            handleThongTin: handleThongTinCommand,
            handleCheckTT: (api, message, threadId, User) =>
                handleCheckTTCommand(api, message, threadId, User, prefix),
            handleCheck: (api, message, threadId) =>
                handleCheckCommand(api, message, threadId, prefix),
            handleCheckIngame: (api, message, threadId) =>
                handleCheckIngameCommand(api, message, threadId, User),
            handleIngame: (api, message, threadId, argsText, User, canManageOthers = false) =>
                handleIngameCommand(
                    api,
                    message,
                    threadId,
                    User,
                    argsText,
                    prefix,
                    canManageOthers
                ),
            handleRemoveIngame: (api, message, threadId, argsText, User) =>
                handleRemoveIngameCommand(
                    api,
                    message,
                    threadId,
                    User,
                    argsText,
                    prefix
                ),
            handlePreventRecall: (api, message, threadId, argsText) =>
                handlePreventRecallCommand(api, message, threadId, GroupSetting, argsText, prefix),
            handleXoaQr: (api, message, threadId, argsText, isSuperAdminUser) =>
                handleXoaQrCommand(api, message, threadId, argsText, isSuperAdminUser, prefix),
            handleNote: (api, message, threadId) =>
                handleNoteCommand(api, message, threadId, prefix),
            handleXoaNote: (api, message, threadId) =>
                handleXoaNoteCommand(api, message, threadId, prefix),
            handleFind: (api, message, threadId, argsText) =>
                handleFindCommand(api, message, threadId, User, argsText, prefix),
            handleKick: (api, message, threadId, argsText) =>
                handleKickCommand(
                    api,
                    message,
                    threadId,
                    GroupSetting,
                    argsText,
                    prefix,
                    kickIntentStore
                ),
            handleMute: (api, message, threadId, argsText) =>
                handleMuteCommand(api, message, threadId, MutedMember, prefix, argsText),
            handleUnmute: (api, message, threadId) =>
                handleUnmuteCommand(api, message, threadId, MutedMember, prefix),
            handleImlang: (api, message, threadId, argsText) =>
                handleImlangCommand(api, message, threadId, MutedMember, prefix, argsText),
            handleCamNoiBay: (api, message, threadId, argsText) =>
                handleCamNoiBayCommand(
                    api,
                    message,
                    threadId,
                    GroupSetting,
                    argsText,
                    prefix
                ),
            handleAutoKick: (api, message, threadId, argsText) =>
                handleAutoKickCommand(
                    api,
                    message,
                    threadId,
                    GroupSetting,
                    KickHistory,
                    argsText,
                    prefix
                ),
            handleAutoKickList: (api, message, threadId) =>
                handleAutoKickListCommand(api, message, threadId, KickHistory, prefix),
            handleAutoKickRemove: (api, message, threadId, argsText) =>
                handleAutoKickRemoveCommand(
                    api,
                    message,
                    threadId,
                    KickHistory,
                    argsText,
                    prefix
                ),
            handleAddQTV: (api, message, threadId) =>
                handleAddQTVCommand(api, message, threadId, GroupKeyMember, prefix),
            handleAddBQT: (api, message, threadId) =>
                handleAddQTVCommand(api, message, threadId, GroupKeyMember, prefix),
            handleRemoveQTV: (api, message, threadId, argsText) =>
                handleRemoveQTVCommand(
                    api,
                    message,
                    threadId,
                    GroupKeyMember,
                    argsText,
                    prefix
                ),
            handleXepHangDay: (api, message, threadId, User, botUid) =>
                handleXepHangChatCommand(api, message, threadId, User, {
                    botUserId: botUid,
                    rankingType: "day",
                }),
            handleXepHangWeek: (api, message, threadId, User, botUid) =>
                handleXepHangChatCommand(api, message, threadId, User, {
                    botUserId: botUid,
                    rankingType: "week",
                }),
            handleXepHangMonth: (api, message, threadId, User, botUid) =>
                handleXepHangChatCommand(api, message, threadId, User, {
                    botUserId: botUid,
                    rankingType: "month",
                }),
            handleXepHangTotal: (api, message, threadId, User, botUid) =>
                handleXepHangChatCommand(api, message, threadId, User, {
                    botUserId: botUid,
                    rankingType: "total",
                }),
            handleResetChat: handleResetChatCommand,
            handleAFK: (api, message, threadId, User) =>
                handleAFKCommand(api, message, threadId, User, prefix),
            handleLove: (api, message, threadId, User) =>
                handleLoveCommand(api, message, threadId, User, prefix),
            handleAsk: (api, message, threadId, argsText) =>
                handleAskCommand(api, message, threadId, argsText, prefix),
            handleNghiep: (api, message, threadId) =>
                handleNghiepCommand(api, message, threadId, prefix),
            handleTim: (api, message, threadId) =>
                handleTimCommand(api, message, threadId, prefix),
            handleLike: (api, message, threadId) =>
                handleLikeCommand(api, message, threadId, prefix),
            handleHaha: (api, message, threadId) =>
                handleHahaCommand(api, message, threadId, prefix),
            handleWow: (api, message, threadId) =>
                handleWowCommand(api, message, threadId, prefix),
            handleKhoc: (api, message, threadId) =>
                handleKhocCommand(api, message, threadId, prefix),
            handlePhanNo: (api, message, threadId) =>
                handlePhanNoCommand(api, message, threadId, prefix),
            handleThiepCuoi: (api, message, threadId) =>
                handleThiepCuoiCommand(api, message, threadId, prefix),
            handleRandom: (api, message, threadId) =>
                handleRandomCommand(api, message, threadId, prefix),
            handleXoaTn: (api, message, threadId) =>
                handleXoaTnCommand(api, message, threadId, prefix),
            handleProtectedOwner: (api, message, threadId, argsText, isSuperAdminUser) =>
                handleProtectedOwnerCommand(api, message, threadId, argsText, isSuperAdminUser, prefix),
        };

        console.log("Zalo bot đã đăng nhập thành công");
        console.log(
            `Lệnh đang nghe: ${commands.helpCommand}, ${commands.helloCommand}, ${commands.thongTinCommand}, ${commands.checkTTCommand}, ${commands.checkCommand}, ${commands.checkIngameCommand}, ${commands.kickCommand}, ${commands.muteCommand}, ${commands.unmuteCommand}, ${commands.camNoiBayCommand}, ${commands.autoKickCommand}, ${commands.autoKickListCommand}, ${commands.autoKickRemoveCommand}, ${commands.goAutoKickCommand}, ${commands.addQTVCommand}, ${commands.removeQTVCommand}, ${commands.xepHangDayCommand}, ${commands.xepHangWeekCommand}, ${commands.xepHangMonthCommand}, ${commands.xepHangTotalCommand}, ${commands.resetChatCommand}, ${commands.afkCommand}, ${commands.loveCommand}, ${commands.askCommand}, ${commands.nghiepCommand}, ${commands.timsoCommand}, ${commands.restrictedUidToggleCommand}, ${commands.thiepCuoiCommand}`
        );

        const messageHandler = createMessageHandler({
            api,
            User,
            MutedMember,
            GroupSetting,
            GroupKeyMember,
            CommandViolation,
            commands,
            botUserId,
            messageStore,
            prefix,
        });
        const groupEventHandler = createGroupEventHandler({
            api,
            GroupSetting,
            User,
            KickHistory,
            kickIntentStore,
            botUserId,
        });
        const weekendRaceReminder = createWeekendRaceReminder({
            api,
            GroupSetting,
            targetGroupIds: ["8257388680843944123"],
        });
        
        const groupNameCache = {};
        api.listener.on("message", (message) => {
            // Run bot command/message processing immediately without blocking on Web UI group-name lookup
            Promise.resolve(messageHandler(message)).catch((err) => {
                console.error("[messageHandler] Unhandled error:", err?.message || err);
            });

            // Broadcast real-time message to local Web UI asynchronously
            (async () => {
                try {
                    const threadId = String(message?.threadId || message?.data?.idTo || message?.data?.threadId || message?.data?.uidFrom || "").trim();
                    const userId = String(message?.data?.uidFrom || "unknown");
                    const text = typeof message?.data?.content === "string" ? message.data.content : "";
                    const dName = String(message?.data?.dName || "Người dùng").trim();
                    const avatar = message?.data?.avatar || message?.data?.senderAvatar || "";

                    if (text && threadId) {
                        if (!groupNameCache[threadId] && threadId.length > 5) {
                            try {
                                const gInfo = await api.getGroupInfo(threadId);
                                const gridInfoMap = gInfo?.gridInfoMap || {};
                                const groupInfo = gridInfoMap[threadId] || Object.values(gridInfoMap)[0];
                                groupNameCache[threadId] = groupInfo?.name || "Nhóm " + threadId;
                            } catch (_) {
                                groupNameCache[threadId] = "Nhóm " + threadId;
                            }
                        }
                        const groupName = groupNameCache[threadId] || threadId;
                        broadcastChatMessage({ threadId, userId, text, dName, groupName, avatar, timestamp: Date.now() });
                    }
                } catch (_) {}
            })();
        });
        
        startWebServer(process.env.PORT || 3005, api, groupNameCache);
        
        api.listener.on("group_event", groupEventHandler);
        weekendRaceReminder.start();
        console.log(
            "[weekend-reminder] Da bat lich nhac tu dong 19:59-20:05 T7/CN (2 phut/lan)."
        );

        // Handle message recall/undo events
        api.listener.on("undo", async (undo) => {
            try {
                console.log("[🔔 UNDO EVENT] Nhận được sự kiện thu hồi tin nhắn");
                
                const threadId = String(undo?.threadId || "").trim();
                if (!threadId) {
                    console.log("[UNDO] Không có threadId");
                    return;
                }

                const setting = await GroupSetting.findOne({ groupId: threadId }).lean();
                if (setting?.preventRecallEnabled !== true) {
                    console.log("[UNDO] Chế độ chống thu hồi chưa được bật");
                    return;
                }

                // Get the recalled message ID
                const globalMsgId = Number(undo?.data?.content?.globalMsgId || 0);
                if (!globalMsgId) {
                    console.log("[UNDO] Không có globalMsgId");
                    return;
                }

                console.log(`[UNDO] Tìm kiếm tin nhắn với ID: ${globalMsgId}`);
                
                // Retrieve the original message from store
                const originalMessage = messageStore.getMessage(threadId, globalMsgId);
                if (!originalMessage) {
                    console.log(`[UNDO] Không tìm thấy tin nhắn bị thu hồi (msgId: ${globalMsgId})`);
                    return;
                }

                const recalledContent = originalMessage.content;
                const recallerName = originalMessage.senderName || `UID ${originalMessage.senderUid}`;

                if (!recalledContent) {
                    console.log("[UNDO] Không có nội dung tin nhắn");
                    return;
                }

                try {
                    const msg = [
                        "� PHÁT HIỆN! 🔥",
                        `${recallerName} vừa thu hồi tin nhắn (bị bắt tại trận 😂)`,
                        "",
                        "📢 NỘI DUNG BẤT CỨU:",
                        `"${recalledContent}"`,
                        "",
                        "💀 Thôi mà, em ơi, cả lò DHA zo mà xem nèee 😅",
                    ].join("\n");

                    await api.sendMessage({ msg }, threadId, 1);
                    console.log(`[🎉 RECALL SUCCESS] Đã gửi thông báo thu hồi tin nhắn cho nhóm ${threadId}`);
                } catch (error) {
                    console.error("Lỗi gửi thông báo thu hồi:", error);
                }
            } catch (error) {
                console.error("Lỗi handler undo:", error);
            }
        });

        let isRestartingOnClose = false;
        api.listener.on("connected", () => {
            console.log(`[Listener] Đã kết nối WebSocket Zalo (${new Date().toISOString()})`);
        });

        api.listener.on("disconnected", (code, reason) => {
            console.warn(
                `[Listener] Mất kết nối WebSocket Zalo (code=${code}, reason=${reason || "none"}) lúc ${new Date().toISOString()}`
            );
        });

        api.listener.on("error", (err) => {
            console.error("[Listener] Lỗi WebSocket Zalo:", err?.message || err);
        });

        api.listener.on("closed", (code, reason) => {
            console.error(
                `[Listener] Kết nối WebSocket Zalo đã đóng hẳn (code=${code}, reason=${reason || "none"}) lúc ${new Date().toISOString()}`
            );
            if (isRestartingOnClose) return;
            isRestartingOnClose = true;

            // Code 3000 = DuplicateConnection (đăng nhập trùng phiên), chờ lâu hơn để tránh vòng lặp restart liên tục
            const delayMs = Number(code) === 3000 ? 15000 : 5000;
            console.log(`[Listener] Sẽ thoát để PM2 tự khởi động lại bot sau ${delayMs / 1000}s...`);
            setTimeout(async () => {
                try {
                    await mongoose.disconnect();
                } catch (_) {}
                process.exit(1);
            }, delayMs);
        });

        api.listener.start({ retryOnClose: true });
        console.log("Đã bật listener (retryOnClose: true)");
    } catch (error) {
        console.error("Khởi động bot thất bại:", error);
        try {
            await mongoose.disconnect();
        } catch (_) {}
        process.exit(1);
    }
}

startBot();
