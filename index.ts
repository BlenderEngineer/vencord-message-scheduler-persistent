/*
 * Vencord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ApplicationCommandInputType, ApplicationCommandOptionType, sendBotMessage } from "@api/Commands";
import { definePluginSettings } from "@api/Settings";
import { sendMessage } from "@utils/discord";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType } from "@utils/types";
import { moment } from "@webpack/common";

interface StoredMessage {
    id: string;
    channelId: string;
    content: string;
    scheduledTime: number;
}

const settings = definePluginSettings({
    showNotifications: {
        type: OptionType.BOOLEAN,
        description: "Show notifications when scheduled messages are sent",
        default: true
    },
    savedMessages: {
        type: OptionType.STRING,
        description: "Internal storage for scheduled messages. Do not edit directly.",
        default: "[]"
    }
});

const logger = new Logger("MessageScheduler");

// In-memory reference to clear timeouts
const activeTimeouts = new Map<string, NodeJS.Timeout>();

function getSavedMessages(): StoredMessage[] {
    try {
        const stored = settings.store.savedMessages;
        if (stored) return JSON.parse(stored);
    } catch (e) {
        logger.error("Failed to parse saved messages", e);
    }
    return [];
}

function saveMessages(msgs: StoredMessage[]) {
    // Save to settings instead of local storage
    settings.store.savedMessages = JSON.stringify(msgs);
}

// Parse relative time like "1h30m", "2d", "30s", etc.
function parseRelativeTime(timeStr: string): number | null {
    const regex = /(\d+)([dhms])/g;
    let match: RegExpExecArray | null;
    let totalMs = 0;
    let found = false;

    while ((match = regex.exec(timeStr)) !== null) {
        found = true;
        const value = parseInt(match[1], 10);
        const unit = match[2];

        switch (unit) {
            case "d":
                totalMs += value * 24 * 60 * 60 * 1000;
                break;
            case "h":
                totalMs += value * 60 * 60 * 1000;
                break;
            case "m":
                totalMs += value * 60 * 1000;
                break;
            case "s":
                totalMs += value * 1000;
                break;
        }
    }

    return found ? totalMs : null;
}

// Parse exact time like "3:30pm", "15:45", or absolute dates like "2026-08-01 12:00"
function parseExactTime(timeStr: string): number | null {
    // Attempt parsing absolute dates first
    const absoluteFormats = [
        "YYYY-MM-DD HH:mm", "YYYY-MM-DD h:mma", "YYYY-MM-DD h:mm a",
        "MM/DD/YYYY HH:mm", "MM/DD/YYYY h:mma",
        "YYYY-MM-DD",
    ];
    let date = moment(timeStr, absoluteFormats, true);
    if (date.isValid()) {
        return date.valueOf();
    }

    // Attempt standard formats
    const formats = [
        "h:mma", "h:mm a", "H:mm", // 3:30pm, 3:30 pm, 15:30
        "ha", "h a", "H", // 3pm, 3 pm, 15
    ];

    for (const format of formats) {
        date = moment(timeStr, format, true);
        if (date.isValid()) {
            let timestamp = date.valueOf();

            // If the time is in the past, add a day
            if (timestamp <= Date.now() + 1000) {
                timestamp += 24 * 60 * 60 * 1000;
            }

            return timestamp;
        }
    }

    // Fallback allowing moment to guess anything
    date = moment(timeStr);
    if (date.isValid()) {
        return date.valueOf();
    }

    return null;
}

function processMessage(msg: StoredMessage) {
    sendMessage(msg.channelId, { content: msg.content }).then(() => {
        if (settings.store.showNotifications) {
            Vencord.Webpack.Common.Toasts.show({
                type: Vencord.Webpack.Common.Toasts.Type.SUCCESS,
                message: "Scheduled message sent!",
                id: "vc-scheduled-message-sent-" + msg.id
            });
        }
    }).catch(err => {
        logger.error(`Failed to send message ${msg.id}:`, err);
    }).finally(() => {
        // Remove from storage
        const msgs = getSavedMessages().filter(m => m.id !== msg.id);
        saveMessages(msgs);
        activeTimeouts.delete(msg.id);
    });
}

function scheduleMessage(msg: StoredMessage, isNew: boolean): void {
    const delay = msg.scheduledTime - Date.now();

    // If it's already in the past, send it immediately with a slight safety delay
    if (delay <= 0) {
        setTimeout(() => processMessage(msg), 1000);
    } else {
        // Note: setTimeout max limit is ~24.8 days. 
        // We will run a check interval inside instead of a pure timeout if > 21 days
        const MAX_TIMEOUT = 2147483647; // 24.8 days
        if (delay > MAX_TIMEOUT) {
            // Check once a day if it's ready.
            const timeoutId = setInterval(() => {
                if (Date.now() >= msg.scheduledTime) {
                    clearInterval(timeoutId);
                    processMessage(msg);
                }
            }, 1000 * 60 * 60 * 24); // daily check
            activeTimeouts.set(msg.id, timeoutId);
        } else {
            const timeoutId = setTimeout(() => {
                processMessage(msg);
            }, delay);
            activeTimeouts.set(msg.id, timeoutId);
        }
    }

    if (isNew) {
        const msgs = getSavedMessages();
        msgs.push(msg);
        saveMessages(msgs);

        if (settings.store.showNotifications) {
            Vencord.Webpack.Common.Toasts.show({
                type: Vencord.Webpack.Common.Toasts.Type.SUCCESS,
                message: `Message scheduled for ${moment(msg.scheduledTime).format("LLL")}`,
                id: "vc-message-scheduled-" + msg.id
            });
        }
    }
}

export default definePlugin({
    name: "MessageScheduler",
    description: "Schedule messages to be sent at a specific time or after a delay (Persistent)",
    authors: [{ name: "MessageScheduler", id: 0n }],
    settings,

    commands: [
        {
            name: "schedule",
            description: "Schedule a message to be sent later",
            inputType: ApplicationCommandInputType.BUILT_IN,
            options: [
                {
                    name: "message",
                    description: "The message to send",
                    type: ApplicationCommandOptionType.STRING,
                    required: true
                },
                {
                    name: "time",
                    description: "When to send (e.g. '1h30m', '3:30pm', '2026-08-01 12:00')",
                    type: ApplicationCommandOptionType.STRING,
                    required: true
                }
            ],
            execute: (args, ctx) => {
                const message = args.find(arg => arg.name === "message")?.value as string;
                const timeStr = args.find(arg => arg.name === "time")?.value as string;

                if (!message || !timeStr) {
                    sendBotMessage(ctx.channel.id, {
                        content: "❌ Please provide both a message and a time."
                    });
                    return;
                }

                // Try to parse as relative time first
                let delay = parseRelativeTime(timeStr);
                let scheduledTime = 0;

                // If not a relative time, try as exact time
                if (delay === null) {
                    const exactTime = parseExactTime(timeStr);
                    if (exactTime !== null) {
                        scheduledTime = exactTime;
                        delay = exactTime - Date.now();
                    } else {
                        sendBotMessage(ctx.channel.id, {
                            content: "❌ Invalid time format. Examples: '1h30m', '3:30pm', 'YYYY-MM-DD HH:mm'."
                        });
                        return;
                    }
                } else {
                    scheduledTime = Date.now() + delay;
                }

                if (delay <= 0) {
                    sendBotMessage(ctx.channel.id, {
                        content: "❌ The scheduled time must be in the future."
                    });
                    return;
                }

                // create random unique ID
                const id = Math.random().toString(36).substring(2, 11) + Date.now().toString(36);

                scheduleMessage({
                    id,
                    channelId: ctx.channel.id,
                    content: message,
                    scheduledTime
                }, true);

                sendBotMessage(ctx.channel.id, {
                    content: `✅ Message scheduled to be sent on **${moment(scheduledTime).format("LLL")}** (${moment(scheduledTime).fromNow()}).`
                });
            }
        },
        {
            name: "scheduled",
            description: "List all scheduled messages",
            inputType: ApplicationCommandInputType.BUILT_IN,
            execute: (_, ctx) => {
                const msgs = getSavedMessages();
                const channelMessages = msgs.filter(msg => msg.channelId === ctx.channel.id);

                if (channelMessages.length === 0) {
                    sendBotMessage(ctx.channel.id, {
                        content: "No scheduled messages for this channel."
                    });
                    return;
                }

                const messageList = channelMessages.map((msg, index) => {
                    const timeStr = moment(msg.scheduledTime).format("LLL");
                    const preview = msg.content.length > 50
                        ? msg.content.substring(0, 47) + "..."
                        : msg.content;

                    return `${index + 1}. **${timeStr}**: ${preview}`;
                }).join("\n");

                sendBotMessage(ctx.channel.id, {
                    content: `**Scheduled Messages:**\n${messageList}`
                });
            }
        },
        {
            name: "cancel-scheduled",
            description: "Cancel a scheduled message",
            inputType: ApplicationCommandInputType.BUILT_IN,
            options: [
                {
                    name: "index",
                    description: "The index of the message to cancel (use /scheduled to see indices)",
                    type: ApplicationCommandOptionType.INTEGER,
                    required: true
                }
            ],
            execute: (args, ctx) => {
                const indexArg = args.find(arg => arg.name === "index")?.value;
                const index = typeof indexArg === "number" ? indexArg : 0;

                if (index <= 0) {
                    sendBotMessage(ctx.channel.id, {
                        content: "❌ Please provide a valid message index (use /scheduled to see indices)."
                    });
                    return;
                }

                const msgs = getSavedMessages();
                const channelMessages = msgs.filter(msg => msg.channelId === ctx.channel.id);

                if (channelMessages.length === 0) {
                    sendBotMessage(ctx.channel.id, {
                        content: "No scheduled messages for this channel."
                    });
                    return;
                }

                if (index > channelMessages.length) {
                    sendBotMessage(ctx.channel.id, {
                        content: `❌ Invalid index. There are only ${channelMessages.length} scheduled messages.`
                    });
                    return;
                }

                const messageToCancel = channelMessages[index - 1];

                // Clear the active timeout
                const activeId = activeTimeouts.get(messageToCancel.id);
                if (activeId) {
                    clearTimeout(activeId as NodeJS.Timeout);
                    clearInterval(activeId as NodeJS.Timeout); // just in case
                    activeTimeouts.delete(messageToCancel.id);
                }

                // Remove from localstorage
                const updatedMsgs = msgs.filter(m => m.id !== messageToCancel.id);
                saveMessages(updatedMsgs);

                sendBotMessage(ctx.channel.id, {
                    content: "✅ Scheduled message cancelled."
                });
            }
        }
    ],

    start() {
        logger.info("Plugin started, loading scheduled messages...");
        const msgs = getSavedMessages();
        let loaded = 0;
        for (const msg of msgs) {
            scheduleMessage(msg, false);
            loaded++;
        }
        logger.info(`Loaded ${loaded} saved messages.`);
    },

    stop() {
        // Clear all scheduled timeouts when plugin is disabled (they will remain in localstorage)
        for (const [id, timeoutId] of activeTimeouts.entries()) {
            clearTimeout(timeoutId as NodeJS.Timeout);
            clearInterval(timeoutId as NodeJS.Timeout);
        }
        activeTimeouts.clear();
        logger.info("Plugin stopped, active timers paused.");
    }
});
