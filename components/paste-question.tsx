"use client";

import { useState } from "react";
import { DumbbellIcon } from "lucide-react";
import { MAX_OWN_QUESTION } from "@/src/core";

export function PasteQuestion({ busy, error, onPractice, actionClassName }: {
	busy: boolean;
	error: string | null;
	onPractice: (question: string) => void;
	actionClassName: string;
}) {
	const [text, setText] = useState("");
	const question = text.trim();
	const send = () => { if (question && !busy) onPractice(question); };
	return (
		<div data-testid="paste-question" className="mt-1.5 rounded-xl border border-dashed border-border/60 px-3 py-2 @xl:py-2.5">
			<div className="flex items-start gap-3">
				<textarea
					data-testid="paste-question-input"
					aria-label="Paste your own question"
					placeholder="Paste your own question"
					rows={1}
					maxLength={MAX_OWN_QUESTION}
					value={text}
					onChange={(e) => setText(e.target.value)}
					onKeyDown={(e) => {
						if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
						e.preventDefault();
						send();
					}}
					className="field-sizing-content max-h-40 min-w-0 flex-1 resize-none bg-transparent font-prose text-(length:--lh-prose-size) outline-none placeholder:text-muted-foreground"
				/>
				<button type="button" disabled={busy || !question} onClick={send} data-testid="paste-question-practice" aria-label="Practice your own question" className={actionClassName}>
					<DumbbellIcon aria-hidden="true" className="size-3" />
					Practice
				</button>
			</div>
			{error && <p role="alert" data-testid="paste-question-error" className="mt-1 text-xs text-destructive">{error}</p>}
		</div>
	);
}
