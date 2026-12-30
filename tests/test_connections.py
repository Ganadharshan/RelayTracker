"""Provider contracts with simulated responses. No accounts or outbound calls."""
import json
import os
import sys
import time
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from engine import models

for provider in ('claude','gemini','custom','ollama','copilot'):
    calls = []
    def fake(endpoint, headers, body, label):
        calls.append((endpoint,headers,body))
        if body is None:
            if provider == 'gemini':
                return {'models':[dict(name='models/sample',supportedGenerationMethods=['generateContent'])]}
            return {'data':[{'id':'sample'}]}
        answer = json.dumps({'ready':True})
        if provider == 'claude':
            assert headers['x-api-key']=='test' and body['output_config']['format']['schema']
            return {'content':[{'type':'text','text':answer}]}
        if provider == 'copilot':
            assert headers['Authorization']=='Bearer test'
            if endpoint==models.GRAPH:
                return {'id':'sample'}
            assert body['contextualResources']['webContext']['isWebEnabled'] is False
            return {'messages':[{'text':answer}]}
        assert body['response_format']['json_schema']['strict']
        return {'choices':[{'message':{'content':answer}}]}
    config = dict(provider=provider,model='sample',key='test' if provider in ('claude','gemini') else '',session='handle')
    with patch.object(models,'request_json',fake), patch.dict(os.environ, {'RELAY_SHARED':'','RELAY_CHAT_ENDPOINT':'https://example.invalid/chat/completions'}), patch.dict(models._sessions,{'handle':('test',time.monotonic()+10)}):
        assert models.preview(dict(config=config,task='test'),{})=={'ready':True}
        if provider in ('claude','gemini','ollama'):
            assert models.list_models(config)=={'models':['sample']}
        assert all('api.openai.com' not in call[0] for call in calls)
with patch.dict(os.environ,{'OPENAI_API_KEY':'never-forward','RELAY_SHARED':''}):
    for provider in ('claude','gemini'):
        try:
            models.list_models(dict(provider=provider))
        except ValueError as e:
            assert 'key' in str(e)
        else:
            raise AssertionError(provider)
print('Provider routing, sample responses, model discovery and key isolation passed.')
