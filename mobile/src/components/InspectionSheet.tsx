import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { colors } from '../theme';
import { Icon } from './Icon';
import { Button, Chip, Field, Row, Sheet, T } from './ui';

const PROBLEM_OPTIONS = ['Brakes', 'Tires', 'Chain', 'Seat / handlebar', 'Smart lock', 'Other'] as const;

export type InspectionMode = 'borrow' | 'return';

export type InspectionResult = {
  problems: string[]; // part names marked "Problem"
  note: string;
  unsafe: boolean;
};

/** Converts ride feedback into the maintenance ticket title. */
export function describeInspection(mode: InspectionMode, r: InspectionResult): string {
  const when = mode === 'borrow' ? 'Bike problem' : 'Ride feedback';
  const note = r.note.trim() ? ` — ${r.note.trim()}` : '';
  return `${when}: ${r.problems.join(', ')}${r.unsafe ? ' (may be unsafe)' : ''}${note}`;
}

type Props = {
  visible: boolean;
  bikeId: string;
  busy?: boolean;
  onClose: () => void;
  onDone: (result: InspectionResult) => void;
};

export function RideExperienceSheet({ visible, bikeId, busy, onClose, onDone }: Props) {
  const [experience, setExperience] = useState<'good' | 'problem' | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [unsafe, setUnsafe] = useState(false);

  // Start every feedback form fresh.
  useEffect(() => {
    if (!visible) return;
    setExperience(null);
    setProblems([]);
    setNote('');
    setUnsafe(false);
  }, [visible]);

  const result: InspectionResult = {
    problems: experience === 'problem' ? problems : [],
    note: experience === 'problem' ? note : '',
    unsafe: experience === 'problem' && problems.length > 0 && unsafe,
  };
  const canSubmit = experience === 'good' || (experience === 'problem' && problems.length > 0);
  const toggleProblem = (problem: string) =>
    setProblems((current) => (current.includes(problem) ? current.filter((item) => item !== problem) : [...current, problem]));

  return (
    <Sheet visible={visible} onClose={busy ? () => {} : onClose}>
      <Row gap={8}>
        <Icon name="sentiment_satisfied" size={26} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <T variant="h3">How was your experience using this bike?</T>
          <T variant="tiny">
            Tell us if you encountered any problems while using {bikeId}.
          </T>
        </View>
      </Row>

      <T variant="label">Did you encounter any problems?</T>
      <Row gap={8} style={{ flexWrap: 'wrap' }}>
        <Chip
          label="No problems"
          icon="thumb_up"
          selected={experience === 'good'}
          activeColor={colors.success}
          onPress={() => {
            setExperience('good');
            setProblems([]);
            setUnsafe(false);
          }}
        />
        <Chip
          label="Yes, I had a problem"
          icon="report_problem"
          selected={experience === 'problem'}
          activeColor={colors.error}
          onPress={() => setExperience('problem')}
        />
      </Row>

      {experience === 'problem' && (
        <>
          <T variant="label">What problem did you encounter?</T>
          <Row gap={8} style={{ flexWrap: 'wrap' }}>
            {PROBLEM_OPTIONS.map((problem) => (
              <Chip
                key={problem}
                label={problem}
                selected={problems.includes(problem)}
                activeColor={colors.error}
                onPress={() => toggleProblem(problem)}
              />
            ))}
          </Row>
          <Field value={note} onChangeText={setNote} placeholder="Tell us what happened (optional)" icon="edit_note" autoCapitalize="sentences" />
          <Chip label="The bike may be unsafe" icon="dangerous" selected={unsafe} activeColor={colors.error} onPress={() => setUnsafe(!unsafe)} />
        </>
      )}

      <Button
        label={experience === 'problem' ? 'Submit Feedback & End Ride' : 'End Ride'}
        icon="lock"
        loading={busy}
        disabled={!canSubmit}
        onPress={() => onDone(result)}
      />
      <Button label="Cancel" variant="ghost" disabled={busy} onPress={onClose} />
    </Sheet>
  );
}
