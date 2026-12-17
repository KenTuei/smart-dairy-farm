export type AnimalFormState = {
  success: boolean;
  message: string;
  fieldErrors?: Record<string, string[]>;
  resetKey: number;
};
