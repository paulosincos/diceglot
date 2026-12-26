// Values that `build.mjs` writes into the bundle with esbuild's `define`.
declare const __VERSION__: string;
declare const __COMMIT__: string;
/** True for the build of the main branch (`next/`), which shows the commit in the footer. */
declare const __NEXT__: boolean;
/** The version and the commit of the build, such as `1.1.0-a1b2c3d`: the query that the page puts on the files it loads. */
declare const __BUILD__: string;
