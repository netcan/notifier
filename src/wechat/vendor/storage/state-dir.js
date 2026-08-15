import path from "node:path";
export function resolveStateDir() {
    return (process.env.WECHAT_STATE_DIR?.trim() ||
        path.join(process.cwd(), "data", "wechat"));
}
//# sourceMappingURL=state-dir.js.map