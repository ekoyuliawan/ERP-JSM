import { ServerValidationError } from './errors';

/**
 * A payment form names the allocations `lines`, as every document's form does, while the API names
 * them `allocations`: a refusal says which allocation it means in the form's own words.
 */
export async function inFormFields<Saved>(save: Promise<Saved>): Promise<Saved> {
  try {
    return await save;
  } catch (error) {
    if (error instanceof ServerValidationError) {
      throw new ServerValidationError(
        error.fields.map((field) => ({
          ...field,
          field: field.field.replace(/^allocations(?=\.|$)/, 'lines'),
        })),
      );
    }
    throw error;
  }
}
