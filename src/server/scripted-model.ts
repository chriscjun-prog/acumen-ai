import { SCRIPTED_MODEL, scriptedModelRequested } from "../agent/scripted-model.ts";
import type { ChatStore } from "../core/ports.ts";
import type { AgentSettings, ModelsSettings, UserSettings } from "../core/settings.ts";

const SCRIPTED_SLOTS: ModelsSettings = {
	strong: { model: { ...SCRIPTED_MODEL } },
	cheap: { model: { ...SCRIPTED_MODEL } },
	vision: { model: { ...SCRIPTED_MODEL } },
};

/** Replace the record's model selection with `models` and `roles`. */
function withSelection(record: UserSettings, models: ModelsSettings | undefined, roles: AgentSettings["models"]): UserSettings {
	const { models: _models, agent, ...rest } = record;
	const { models: _roles, ...agentRest } = agent ?? {};
	const nextAgent: AgentSettings | undefined = roles ? { ...agentRest, models: roles } : agent ? agentRest : undefined;
	return { ...rest, ...(models ? { models } : {}), ...(nextAgent ? { agent: nextAgent } : {}) };
}

interface FileSettingsStore {
	readSettings(): UserSettings | null;
	writeSettings(raw: unknown): UserSettings;
}

/** The settings store as the scripted model sees it; the file store itself when the switch is off. */
export function scriptedSettingsStore(file: FileSettingsStore): FileSettingsStore {
	const overlay = (record: UserSettings | null) => withSelection(record ?? { version: 1 }, SCRIPTED_SLOTS, undefined);
	return {
		readSettings: () => {
			const record = file.readSettings();
			return scriptedModelRequested() ? overlay(record) : record;
		},
		writeSettings: (raw) => {
			if (!scriptedModelRequested() || typeof raw !== "object" || raw === null) return file.writeSettings(raw);
			const stored = file.readSettings();
			return overlay(file.writeSettings(withSelection(raw as UserSettings, stored?.models, stored?.agent?.models)));
		},
	};
}

export function scriptedChatStore(file: ChatStore): ChatStore {
	if (!scriptedModelRequested()) return file;
	return {
		...file,
		getChat: (id) => {
			const record = file.getChat(id);
			return record && { ...record, settings: { model: { ...SCRIPTED_MODEL } } };
		},
		saveSettings: () => {},
	};
}
