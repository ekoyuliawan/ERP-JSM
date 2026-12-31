// The controller that checks an empty isian when it is left stays behind lib/formController.
// want: no-restricted-imports
import { Controller } from 'react-hook-form';
// want: no-restricted-imports
import { useController } from 'react-hook-form';
// What has no isian to leave is taken from react-hook-form as it is.
import { useForm, useWatch } from 'react-hook-form';

export const bare = [Controller, useController, useForm, useWatch];
