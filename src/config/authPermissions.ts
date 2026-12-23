import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
  userAc,
} from "better-auth/plugins/admin/access";

const statements = {
  ...defaultStatements,
  marketplace: ["manageListings", "manageSellers", "viewAnalytics"],
} as const;

const accessControl = createAccessControl(statements);

export const authRoles = {
  admin: accessControl.newRole({
    ...adminAc.statements,
    marketplace: ["manageListings", "manageSellers", "viewAnalytics"],
  }),
  user: accessControl.newRole({
    ...userAc.statements,
    marketplace: [],
  }),
  seller: accessControl.newRole({
    ...userAc.statements,
    marketplace: ["manageListings"],
  }),
};

export { accessControl };
