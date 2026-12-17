"""Воспроизводимый запуск тестов с машиночитаемым протоколом."""
import json,platform,sys,time,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT));sys.path.insert(0,str(Path(__file__).parent))

class Result(unittest.TextTestResult):
    def startTest(self,test):self.started=time.perf_counter();super().startTest(test)
    def addSuccess(self,test):
        super().addSuccess(test);rows.append({'test':test.id(),'status':'passed','seconds':round(time.perf_counter()-self.started,4)})
    def addFailure(self,test,err):
        super().addFailure(test,err);rows.append({'test':test.id(),'status':'failed'})
    def addError(self,test,err):
        super().addError(test,err);rows.append({'test':test.id(),'status':'error'})

rows=[];suite=unittest.defaultTestLoader.discover(str(ROOT/'tests'),pattern='test_*.py')
result=unittest.TextTestRunner(verbosity=2,resultclass=Result).run(suite)
dest=ROOT/'docs/testing';dest.mkdir(parents=True,exist_ok=True)
(dest/'test-results.json').write_text(json.dumps({'python':platform.python_version(),'type':'HTTP API and SQLite integration tests using TestClient','tests_run':result.testsRun,'failures':len(result.failures),'errors':len(result.errors),'results':rows},ensure_ascii=False,indent=2))
sys.exit(not result.wasSuccessful())
