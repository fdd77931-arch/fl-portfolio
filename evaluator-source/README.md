# Product-Focus LLM Evaluator

[公开工作台](https://fdd77931-arch.github.io/fl-portfolio/evaluator/) · [可画网页设计](https://canva.link/cc9avn5wdadqq5c) · [实验报告与面试材料](REPORT.md)

## 运行

需要 Node 22+、Python 3.11+。在此目录运行。默认无需密钥，固定回放支持基线、逐条复盘、导出与历史对比。

```sh
npm ci
npm run dev
```

打开 http://localhost:3000 。公开演示使用 public/cases.csv 和 public/replay.json。CSV 的 required 是必需字符串，或 json:字段=值。tool 比对实际工具调用名称。当前工具样例评价调用意图，未执行真实说明书检索。多轮样例使用历史转录文本。

## 实际模型批测

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
export EVAL_PROVIDERS='{"Qwen":{"url":"https://dashscope.aliyuncs.com/compatible-mode/v1","model":"qwen-plus","key_env":"QWEN_KEY"},"DeepSeek":{"url":"https://api.deepseek.com","model":"deepseek-chat","key_env":"DEEPSEEK_KEY"}}'
export JUDGE=Qwen
# 在后端环境设置 QWEN_KEY 与 DEEPSEEK_KEY
uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

另开终端运行 `NEXT_PUBLIC_EVAL_API=http://127.0.0.1:8000 npm run dev`。测试用例页可导入 CSV 和修改系统提示词。每个“模型 × 用例”调用一次候选模型及一次裁判，最多四组并发。裁判返回 0–4 分和理由，3 分起通过。前端客观规则可将通过改判为失败。执行异常单列。历史保存在当前浏览器，回归对齐同一用例集、运行模式、模型名称和用例 ID。比较模型版本时保留策略名称并更改后端模型配置。

## 部署

在源目录运行 `NEXT_PUBLIC_BASE_PATH=/fl-portfolio/evaluator npm run build`，把 out/ 内容复制到作品集发布分支的 evaluator/，保留仓库根目录 .nojekyll。源代码位于 evaluator-source/。子路径要与仓库匹配。

可选远程 API：将 FastAPI 部署到支持 Python 的私有服务，ORIGINS 设为前端来源。cloudflare/ 提供 Workers 转发入口，将 FASTAPI_ORIGIN 改成真实服务地址，在该目录运行 npx wrangler deploy。对外使用付费模型前，应在 Worker 和源站配置访问控制与配额。前端构建时将 NEXT_PUBLIC_EVAL_API 指向受保护的服务。GitHub Pages 公开演示无需远程 API。
