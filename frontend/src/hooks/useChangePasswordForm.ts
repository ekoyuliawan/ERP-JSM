import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';

import { changePasswordSchema, type ChangePasswordValues } from '../lib/passwordForm';

/** The input of ChangePasswordForm, held by who shows it, which knows what leaving it loses. */
export function useChangePasswordForm() {
  return useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    mode: 'onTouched',
    shouldFocusError: false,
    defaultValues: { current_password: '', new_password: '', repeat_password: '' },
  });
}
