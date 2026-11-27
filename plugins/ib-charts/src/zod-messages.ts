import { config } from "zod";
import en from "zod/v4/locales/en.js";

// Bundling tree-shakes zod's default English messages, so set them explicitly.
config(en());
