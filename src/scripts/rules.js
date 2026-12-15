// Shared by the browser and the server so both enforce the same rules.
export const THREAD_TAGS = Object.freeze(['Boundary', 'Failure Mode', 'Architecture', 'RFC', 'Incident']);
export const VERDICTS = Object.freeze({ BYPASS: 'crimson', 'BOUNDARY-FIX': 'amber', BENCHMARK: 'cyan', VERIFIED: 'emerald' });
export const REACTIONS = Object.freeze(['fire', 'target', 'test']);
