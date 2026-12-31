import { useState } from 'react';
import { type FieldValues, useForm, type UseFormProps } from 'react-hook-form';

/**
 * The form of one record of settings saved in place. It holds what the input on screen started
 * from, its version (`start`) included: newer data takes its place only while nothing is unsaved,
 * so a save over someone else's change is reported as a conflict instead of overwriting it.
 */
export function useSettingsForm<Settings extends { version: number }, Values extends FieldValues>(
  settings: Settings,
  toValues: (settings: Settings) => Values,
  options?: Pick<UseFormProps<Values>, 'resolver' | 'mode'>,
) {
  const [start, setStart] = useState(settings);
  const form = useForm<Values>({
    ...options,
    values: toValues(start),
    // What was entered while a save ran stays, over the values it saved.
    resetOptions: { keepDirtyValues: true },
  });
  if (!form.formState.isDirty && start.version !== settings.version) {
    setStart(settings);
  }
  const saveThrough = async (save: () => Promise<Settings>) => {
    const sent = JSON.stringify(form.getValues());
    const saved = await save();
    // Nothing entered meanwhile: the form shows what was saved, as the server wrote it.
    if (JSON.stringify(form.getValues()) === sent) {
      form.reset(toValues(saved), { keepDirtyValues: false });
    }
    setStart(saved);
  };
  return { ...form, start, saveThrough };
}
