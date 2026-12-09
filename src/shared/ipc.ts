/** The IPC channel names, shared by the main process and the preload script so both sides use the same strings. */
export const IPC = {
  // Invoked by the renderer.
  projectsList: 'projects:list',
  projectsImport: 'projects:import',
  projectsRemove: 'projects:remove',
  projectsSelect: 'projects:select',
  projectsSelected: 'projects:selected',

  tasksList: 'tasks:list',
  tasksGet: 'tasks:get',
  tasksSetStatus: 'tasks:setStatus',
  tasksArchive: 'tasks:archive',
  tasksApprovePlan: 'tasks:approvePlan',
  tasksDisapprovePlan: 'tasks:disapprovePlan',

  runsList: 'runs:list',
  runsResearch: 'runs:research',
  runsStart: 'runs:start',
  runsStop: 'runs:stop',
  runsMerge: 'runs:merge',

  modelsList: 'models:list',
  modelsSet: 'models:set',

  chatGet: 'chat:get',
  chatSend: 'chat:send',

  sequenceGet: 'sequence:get',
  sequenceStart: 'sequence:start',
  sequenceStop: 'sequence:stop',

  workLogList: 'workLog:list',

  // Sent by the main process.
  tasksChanged: 'tasks:changed',
  runChanged: 'run:changed',
  chatEvent: 'chat:event',
  sequenceChanged: 'sequence:changed',
  workLogEntry: 'workLog:entry',
} as const;
