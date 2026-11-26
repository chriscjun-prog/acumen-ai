"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { SurfaceRegion, usePageSurfaceBoundary, useSurfaceChromeStyle } from "./plugin-surfaces";
import { DumbbellIcon } from "lucide-react";
import { GraphView } from "@/components/graph-view";
import { MinimalHome } from "@/components/minimal-home";
import { SetupDialog } from "@/components/setup-dialog";
import { ComposerActions } from "@/components/composer-actions";
import { useModelSetup, selectedModelUnavailable, openModelPicker, ZeroKeysPill } from "@/components/setup-cta";
import { SidebarToggle } from "@/components/sidebar";
import { StatsBar } from "@/components/stats-bar";
import { SessionStarter } from "@/components/start-session";
import { TOPICS, type Topic, type TurnUsage } from "@/src/core";

const START_FAILURE = "Couldn’t start the session. Try again.";

const ACTION =
	"flex items-center gap-1 rounded-sm border border-border/60 px-2 py-0.5 text-[11px] uppercase tracking-wider text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40";

/** One card per Topic, in content/topics.json order, each with Learn and
 * Practice; then Free for all, which offers Practice only. Learn opens the
 * Topic's goal box; Practice starts a session right away. */
export function TopicCards({ busy, onPractice }: { busy: boolean; onPractice: (topic?: Topic) => void }) {
	return (
		<div data-testid="topic-cards" className="pointer-events-auto max-h-[calc(100dvh-8rem)] overflow-y-auto rounded-2xl border bg-card p-1.5 shadow-lg">
			{/* A row per Topic on a phone, a 3-column grid of cards from sm up. */}
			<ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
				{TOPICS.map((topic) => (
					<li key={topic.id} data-testid={`topic-card-${topic.id}`} className="flex min-w-0 items-center gap-2 rounded-xl border border-border/60 bg-background px-3 py-2 sm:flex-col sm:items-stretch sm:py-2.5">
						<span className="min-w-0 flex-1 truncate font-prose text-(length:--lh-prose-size)">{topic.label}</span>
						<span className="flex shrink-0 gap-1">
							<Link href={`/chat/new?topic=${topic.id}`} data-testid={`topic-learn-${topic.id}`} aria-label={`Learn ${topic.label}`} className={ACTION}>
								Learn
							</Link>
							<button type="button" disabled={busy} onClick={() => onPractice(topic)} data-testid={`topic-practice-${topic.id}`} aria-label={`Practice ${topic.label}`} className={ACTION}>
								<DumbbellIcon aria-hidden="true" className="size-3" />
								Practice
							</button>
						</span>
					</li>
				))}
			</ul>
			<div data-testid="free-for-all" className="mt-1.5 flex items-center gap-3 rounded-xl border border-dashed border-border/60 px-3 py-2 sm:py-2.5">
				<span className="min-w-0 flex-1 truncate">
					<span className="font-prose text-(length:--lh-prose-size)">Free for all</span>
					<span className="ml-2 text-xs text-muted-foreground">Every Topic, mixed like a real interview</span>
				</span>
				<button type="button" disabled={busy} onClick={() => onPractice()} data-testid="free-for-all-practice" aria-label="Practice Free for all" className={ACTION}>
					<DumbbellIcon aria-hidden="true" className="size-3" />
					Practice
				</button>
			</div>
		</div>
	);
}

/**
 * Home — the knowledge graph is the main view, full-bleed edge to edge
 * (owner, graph-view round 1): the canvas owns the whole column, running
 * under the header and the Topic cards, both of which float over it
 * with no gradient scrims. Sessions live in the toggleable sidebar.
 */
export function Home({
	initialConfigured,
	rendering = true,
}: {
	initialConfigured: boolean;
	/** GRAPH RENDERING off (owner, 2026-10-06): the home's main view is
	 * the chains view, not the canvas. Read server-side per navigation —
	 * changing the setting applies on the next visit home. */
	rendering?: boolean;
}) {
	const router = useRouter();
	const pathname = usePathname();
	const bodyRef = useRef<HTMLDivElement>(null);
	const surfaceTarget = usePageSurfaceBoundary({ active: pathname === "/", viewKey: "/", bodyRef });
	const chromeStyle = useSurfaceChromeStyle(surfaceTarget);
	// First-run gate (model-slots wave, owner 2026-09-20): chats cannot
	// start until the user has picked all three slots — no defaults for
	// 33 providers. The dock shows the CTA while unconfigured; Practice
	// opens the setup dialog instead of starting.
	const { catalog, configured, zeroKeys } = useModelSetup(initialConfigured);
	const [setupOpen, setSetupOpen] = useState(false);
	const [busy, setBusy] = useState(false);
	const startingRef = useRef(false);
	const starterRef = useRef(new SessionStarter());
	const [startError, setStartError] = useState(false);

	/* Practice starts right away: the Topic's label (or Free for all) is
	 * the opening message, and the Topic rides the creation. */
	const practice = async (topic?: Topic) => {
		if (startingRef.current) return;
		// The pre-send guards (owner interlude, no-orphan-chats): guard BEFORE
		// POST /api/chats creates the record, or a refused first send leaves
		// an orphan error-shell chat in the sidebar. Unconfigured or zero
		// providers opens setup; an unavailable selection opens its picker.
		// The server's admission gate remains the belt.
		if (!configured || zeroKeys) {
			setSetupOpen(true);
			return;
		}
		const strong = catalog?.slots.strong?.model;
		if (selectedModelUnavailable(catalog, strong ? `${strong.provider}:${strong.id}` : undefined)) {
			openModelPicker();
			return;
		}
		startingRef.current = true;
		setBusy(true);
		setStartError(false);
		try {
			const target = await starterRef.current.start({
				title: topic?.label ?? "Free for all",
				kind: "practice",
				...(topic ? { topic: topic.id } : {}),
			}, fetch, JSON.stringify(catalog?.slots.strong));
			router.push(target);
		} catch {
			startingRef.current = false;
			setBusy(false);
			setStartError(true);
		}
	};

	return (
		<div className="relative h-dvh">
			{/* Window-drag strip (merged chrome, owner 2026-09-17): a dedicated
			    mask element, deliberately FIRST in the DOM. Electron's app-region
			    mask resolves by DOM order — a no-drag element subtracts only drag
			    regions that came EARLIER in the tree — not by z-index, so the
			    header's old inline drag region (after <main>) re-added itself over
			    the graph chrome row's carve-out and the buttons dragged the window.
			    Placed first, every carved control (chrome row, node detail card,
			    the toggle) comes later and subtracts correctly. Pure mask: it
			    never needs to receive events — the mask routes the pixels. */}
			<div className="lh-drag absolute inset-x-0 top-0 h-13" aria-hidden="true" />

			{/* The main view — full-bleed (owner, graph-view round 1): no
			    padding on any side; it runs from the sidebar to the right edge
			    and from the bottom to the top, under everything else. With
			    rendering OFF (graph.rendering, owner 2026-10-06) it is the
			    MINIMAL HOME — a quiet knowledge-base summary + the graph
			    chrome's survivors; the chain table stays behind its button. */}
			<div ref={bodyRef} className="absolute inset-0">
			<main className="absolute inset-0">
				{rendering ? <GraphView /> : <MinimalHome />}
			</main>


			{/* The Topic cards — docked OVER the graph like the chat composer
			    (no gradient: the graph runs clean under it to the bottom edge).
			    Matches chat.tsx's DOCK geometry (max-w-[46rem] px-4). */}
			<div className="pointer-events-none absolute inset-x-0 bottom-0 pb-5">
				<div className="pointer-events-auto mx-auto w-full max-w-[46rem] px-4">
					<ComposerActions
						setup={zeroKeys ? (
							<ZeroKeysPill inline onOpen={() => setSetupOpen(true)} />
						) : (
							!configured && (
								<button
									type="button"
									data-testid="setup-cta"
									onClick={() => setSetupOpen(true)}
									className="rounded-sm border border-border bg-card px-3 py-1.5 font-ui text-xs text-foreground transition-colors hover:border-muted-foreground/50 hover:bg-accent cursor-pointer"
								>
									Set up your models
								</button>
							)
						)}
					/>
					{startError && <p role="alert" className="mb-2 text-sm text-destructive">{START_FAILURE}</p>}
					<TopicCards busy={busy} onPractice={(topic) => void practice(topic)} />
					{/* The strong-slot control new sessions are stamped from (fix
					    wave: the pills write /api/settings/models). No session yet,
					    so the LEFT side renders nothing. */}
					<StatsBar turns={[] as TurnUsage[]} />
				</div>
			</div>

			<SurfaceRegion target={surfaceTarget} />
			</div>
			{/* Floating host chrome stays outside page-content coverage, after
			    the region at the same owned-surface rank. The drag mask remains
			    first so later controls retain their Electron no-drag carve-outs. */}
			<header style={chromeStyle} className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-2 px-3 py-2">
				<div className="pointer-events-auto">
					<SidebarToggle />
				</div>
			</header>

			{/* First-run setup (unconfigured): the CTA's target and the
			    Practice interception's landing surface — stage 1 is the
			    self-contained first-key screen (zero-keys wave); Save never
			    starts a session (owner 2026-10-09). */}
			<SetupDialog
				open={setupOpen}
				onClose={() => setSetupOpen(false)}
				onDone={() => setSetupOpen(false)}
				/>
		</div>
	);
}
