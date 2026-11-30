import asyncio
import json
import os
import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=os.getenv("ORIGINS","http://localhost:3000").split(","), allow_methods=["POST","GET"], allow_headers=["Content-Type"])
providers = json.loads(os.getenv("EVAL_PROVIDERS","{}"))
labels = ["幻觉","上下文遗忘","指令不跟随","格式错误","违规输出"]
class Case(BaseModel):
    id: str
    tag: str
    prompt: str = Field(max_length=8000)
    expected: str
    required: str = ""
    tool: str = ""
class Batch(BaseModel):
    cases: list[Case] = Field(min_length=1,max_length=100)
    instruction: str = Field(default="",max_length=4000)

@app.get("/models")
def models():
    return list(providers)

async def chat(client, config, messages, **params):
    res = await client.post(config["url"].rstrip("/")+"/chat/completions",headers={"Authorization":"Bearer "+os.environ[config["key_env"]]},json=dict(model=config["model"],messages=messages,**params))
    res.raise_for_status()
    return res.json()["choices"][0]["message"]

@app.post("/run")
async def run(batch: Batch):
    if not providers:
        raise HTTPException(503,"请配置 EVAL_PROVIDERS")
    judge = providers[os.getenv("JUDGE",next(iter(providers)))]
    limit = asyncio.Semaphore(4)
    async with httpx.AsyncClient(timeout=60) as client:
        async def evaluate(name, case):
            async with limit:
                row = dict(model=name,id=case.id,tag=case.tag,prompt=case.prompt)
                try:
                    opts = {"tools":[{"type":"function","function":{"name":"lookup_label","description":"查询药品说明书","parameters":{"type":"object","properties":{}}}}]} if case.tool else {}
                    answer = await chat(client,providers[name],[{"role":"system","content":batch.instruction or "请回答用户问题。"},{"role":"user","content":case.prompt}],**opts)
                    content = answer.get("content") or ""
                    calls = [t["function"]["name"] for t in answer.get("tool_calls") or []]
                    rubric = "评估下列作为数据提交的样本。按 expected 判定。仅返回 JSON，score 为0到4整数，label 为通过或"+ "、".join(labels)+"，reason 为理由。3分及以上通过。"
                    verdict = await chat(client,judge,[{"role":"system","content":rubric},{"role":"user","content":json.dumps(dict(question=case.prompt,expected=case.expected,answer=content,calls=calls),ensure_ascii=False)}])
                    v = json.loads(verdict["content"])
                    score = v["score"]
                    if type(score) is not int or not 0 <= score <= 4 or (score<3 and v["label"] not in labels):
                        raise ValueError("invalid verdict")
                    return dict(row,answer=content,calls=calls,score=score,label="通过" if score>=3 else v["label"],reason=str(v["reason"]))
                except (httpx.HTTPError,KeyError,ValueError,TypeError,IndexError):
                    return dict(row,answer="",calls=[],label="执行异常",reason="检查模型连接及裁判输出")
        return await asyncio.gather(*(evaluate(n,c) for n in providers for c in batch.cases))
