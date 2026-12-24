function userHasRole(role, expectedRole) {
    return role?.split(",").map((item) => item.trim()).includes(expectedRole) ?? false;
}
export function verifyAdmin(req, res, next) {
    const user = req.user;
    if (!user) {
        res.status(401).json({
            message: "Please log in first",
        });
        return;
    }
    if (!userHasRole(user.role, "admin")) {
        res.status(403).json({
            message: "Admin access is required",
        });
        return;
    }
    next();
}
