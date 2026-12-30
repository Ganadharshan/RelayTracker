"""Offline regression cases for Chrome edits, retries and saved batch wording."""
from pathlib import Path
import sys
import base64

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from engine import core

file=base64.b64encode(Path(sys.argv[1]).read_bytes()).decode()
name='Daniel Cho'
saved={'lead':'Thanks for your work on this.', 'ask':'Could you share an update?'}
state=core.handle(dict(op='action', action='edit', name=name, file=file, **saved))['state']

def nano(prompt, answers, **kwargs):
    return core.handle(dict(op='model', file=file, name=name, state=state, style=prompt,
                            config=dict(provider='nano', answers=list(answers)), **kwargs))

facts=nano('Make it direct',[])['browserPrompt']['facts']
assert facts['current']==saved
assert 'unchanged' in str(nano('Make it direct',[saved])['browserPrompt']['facts']['corrections'])
changed={'lead':'The item below is overdue.', 'ask':'Please send a status update.'}
assert nano('Make it direct',[saved,changed])['lead']==changed['lead']
try:
    nano('Make it direct',[saved, saved])
except ValueError as exc:
    assert 'two attempts' in str(exc)
else:
    raise AssertionError('Repeated batch wording was accepted')
current=dict(subject='Project Elm schedule', lead='Thank you — I appreciate your work.', ask='Could you share an update?')
chat=dict(task='chat',current=current)
assert nano('Shorten the subject',[],**chat)['browserPrompt']['schema']['required']==['subject']
longer=dict(subject='Project Elm schedule progress')
assert 'shorter' in str(nano('Shorten the subject',[longer],**chat)['browserPrompt']['facts']['corrections'])
result=nano('Shorten the subject',[longer,dict(subject='Schedule')],**chat)
assert result['lead']==current['lead'] and result['ask']==current['ask'] and result['subject']=='Schedule'
assert state['reviews'][name]['lead']==saved['lead']
print('Verified saved batch context, repeat detection, shorter subjects and untouched fields.')
