import React from 'react';
import { AbsoluteFill, Audio, Sequence, staticFile } from 'remotion';
import { DeptHeadLoadsScene } from './scenes/DeptHeadLoadsScene';
import { HookScene } from './scenes/HookScene';
import { MasterTimetableScene } from './scenes/MasterTimetableScene';
import { OutroScene } from './scenes/OutroScene';
import { RegistrarCspScene } from './scenes/RegistrarCspScene';
import { TeacherPreferencesScene } from './scenes/TeacherPreferencesScene';
import { COLORS, SCENES } from './theme';

export const PlanoraPromo: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.canvas }}>
      <Audio src={staticFile('audio/mix.mp3')} />
      <Sequence from={SCENES.hook.from} durationInFrames={SCENES.hook.durationInFrames}>
        <HookScene />
      </Sequence>
      <Sequence from={SCENES.teacher.from} durationInFrames={SCENES.teacher.durationInFrames}>
        <TeacherPreferencesScene />
      </Sequence>
      <Sequence from={SCENES.deptHead.from} durationInFrames={SCENES.deptHead.durationInFrames}>
        <DeptHeadLoadsScene />
      </Sequence>
      <Sequence
        from={SCENES.registrarCsp.from}
        durationInFrames={SCENES.registrarCsp.durationInFrames}
      >
        <RegistrarCspScene />
      </Sequence>
      <Sequence from={SCENES.timetable.from} durationInFrames={SCENES.timetable.durationInFrames}>
        <MasterTimetableScene />
      </Sequence>
      <Sequence from={SCENES.outro.from} durationInFrames={SCENES.outro.durationInFrames}>
        <OutroScene />
      </Sequence>
    </AbsoluteFill>
  );
};
