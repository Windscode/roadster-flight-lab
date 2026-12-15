import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {RoadsterSim} from '../dist/physics.js';
import {MODEL_VERSION} from '../dist/vehicle-models.js';
import {MODEL_BUILD_ID} from '../dist/model-build.js';
import {REPORT_VERSION} from '../scripts/qa-report-version.mjs';
import {replayEligibility,prepareRecordedStateForCurrentModel,executeExperiment,validateExperimentRecord,contentLabel} from '../dist/experiment-records.js';
const sourceRelease=process.argv[2]??'1.0';
assert.ok(['1.0','1.1','1.2','1.3','1.4'].includes(sourceRelease));
const sourceVersion=sourceRelease+'.0',path=`qa/browser-${sourceRelease}/${sourceRelease==='1.4'?'keyboard-route':['1.2','1.3'].includes(sourceRelease)?'keyboard-weave':'day-replay'}.json.gz`,bytes=gunzipSync(readFileSync(path)),record=JSON.parse(bytes),original=JSON.stringify(record),createSim=s=>new RoadsterSim(s.params,{world:s.worldType});
assert.equal(record.identity.modelVersion,sourceVersion);validateExperimentRecord(record);
assert.equal(replayEligibility(record).exact,false);assert.equal(replayEligibility(record).recompute,true);
const sim=createSim(record.initialSnapshot.physical),live=sim.exportState();
assert.throws(()=>prepareRecordedStateForCurrentModel(record,sim),/迁移器/);assert.deepEqual(sim.exportState(),live);
const mapped=prepareRecordedStateForCurrentModel(record,sim,{recompute:true});
const defaults={...(sourceRelease==='1.4'?{}:{liftOffBraking:true}),liftArmX:.59,liftArmZ:1.42,liftCantXDeg:0,liftCantZDeg:0,payloadKg:0,payloadArmX:.35,payloadArmZ:.65};
const migration=mapped.compatibility.migration;
assert.deepEqual(migration.geometryMapping.from,record.initialSnapshot.physical.geometryIdentity);
assert.deepEqual(migration.geometryMapping.to,sim.exportState().geometryIdentity);
assert.notEqual(migration.geometryMapping.from.signature,migration.geometryMapping.to.signature);
assert.deepEqual(migration.changed,['modelVersion','geometryIdentity',...Object.keys(defaults).map(k=>'params.'+k)]);
assert.deepEqual(migration.addedDefaultState,[]);
assert.deepEqual(Object.keys(migration.parameterMapping),Object.keys(defaults));
const originalParams={...mapped.physical.params};
for(const [key,value]of Object.entries(defaults)){
  assert.equal(originalParams[key],value);assert.equal(migration.parameterMapping[key].value,value);
  assert.ok(migration.parameterMapping[key].meaning);delete originalParams[key];
}
assert.deepEqual({...mapped.physical,geometryIdentity:migration.geometryMapping.from,params:originalParams,modelVersion:sourceVersion},record.initialSnapshot.physical);sim.importState(mapped.physical);
const result=await executeExperiment(record,{createSim,recompute:true,yieldEvery:0});
assert.equal(result.status,'completed');assert.equal(result.completedSteps,({'1.2':12534,'1.3':11721,'1.4':6772}[sourceRelease]??21600));assert.equal(result.execution,'current-model-recompute');assert.equal(result.reproduction.status,'not_applicable');assert.equal(result.reproduction.expectedAgreement,false);assert.equal(JSON.stringify(record),original);
const rejects=[];
for(const [name,mutate]of [['world',s=>{s.geometryIdentity.signature='00000000';}],['missing-state',s=>{delete s.state._observationSeed;}],['missing-parameter',s=>{delete s.params.wheelRadius;}],['extra-parameter',s=>{s.params.futureUnknownParameter=1;}]]){
 const altered=structuredClone(record);mutate(altered.initialSnapshot.physical);altered.initialSnapshot.stateLabel=contentLabel(altered.initialSnapshot.physical);const target=createSim(record.initialSnapshot.physical),before=target.exportState();
 assert.throws(()=>{const ready=prepareRecordedStateForCurrentModel(altered,target,{recompute:true});target.importState(ready.physical);});assert.deepEqual(target.exportState(),before);rejects.push(name);
}
const unsupported=structuredClone(record);unsupported.identity.modelVersion='1.0.9';unsupported.initialSnapshot.identity.modelVersion='1.0.9';unsupported.initialSnapshot.physical.modelVersion='1.0.9';unsupported.initialSnapshot.stateLabel=contentLabel(unsupported.initialSnapshot.physical);assert.equal(replayEligibility(unsupported).recompute,false);
mkdirSync(`qa/release-${REPORT_VERSION}`,{recursive:true});writeFileSync(`qa/release-${REPORT_VERSION}/migration-from-${sourceRelease}.json`,JSON.stringify({status:'passed',modelVersion:MODEL_VERSION,modelBuildId:MODEL_BUILD_ID,source:path,sourceSha256:createHash('sha256').update(bytes).digest('hex'),steps:result.completedSteps,statusLabel:result.reproduction.status,compatibility:result.compatibility,summary:result.summary,sourceUnchanged:true,rejected:rejects,scope:`Complete browser-recorded ${sourceRelease} city loop recomputed by the current model. Source state, parameters, inputs and provenance are preserved.`},null,2)+'\n');
console.log(`PASS ${sourceRelease} → ${MODEL_VERSION} explicit recompute: ${result.completedSteps} actual solver steps; unsupported/missing state mappings rejected`);
