export type OperatorActionState = {
  success: boolean;
  message: string;
  fieldErrors?: Record<string, string[]>;
};

export type OperatorAccount = {
  id: string;
  fullName: string;
  email: string;
  membershipIsActive: boolean;
  userIsActive: boolean;
  createdAt: Date;
};
