"use client";

import { useState } from "react";
import { DumbbellIcon } from "lucide-react";

/** Matches the server's cap on a learner's own question. */
const MAX_QUESTION = 4_000;

/** Paste your own question, on Home: it opens Practice on the question as a card tagged "Your question". */
export function PasteQuestion({ busy, error, onPractice, action }: {
	busy: boolean;
	/** Why the last paste was refused, such as a question that can't be filed under a Topic. */
	error: string | null;
	onPractice: (question: string) => void;
	/** The Topic cards' button style. */
	action: string;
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
					maxLength={MAX_QUESTION}
					value={text}
					onChange={(e) => setText(e.target.value)}
					onKeyDown={(e) => {
						if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
						e.preventDefault();
						send();
					}}
					className="field-sizing-content max-h-40 min-w-0 flex-1 resize-none bg-transparent font-prose text-(length:--lh-prose-size) outline-none placeholder:text-muted-foreground"
				/>
				<button type="button" disabled={busy || !question} onClick={send} data-testid="paste-question-practice" aria-label="Practice your own question" className={action}>
					<DumbbellIcon aria-hidden="true" className="size-3" />
					Practice
				</button>
			</div>
			{error && <p role="alert" data-testid="paste-question-error" className="mt-1 text-xs text-destructive">{error}</p>}
		</div>
	);
}
