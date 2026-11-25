import type { ImageSnapshot } from "../../core/contracts.ts";

/** One bounded, upright, metadata-free snapshot; path is provenance, not identity.
 *
 * Acumen (hosted server): the loaders that read a learner image from a
 * server path (show_image, visual `image`) are removed. The type stays for
 * the visual maker's annotation seam and for saved records. */
export interface LearnerImage extends ImageSnapshot {
	path: string;
	snapshotId: string;
}
