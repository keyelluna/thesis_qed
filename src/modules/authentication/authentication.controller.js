const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const connection = require("../../../config/db"); // mysql2 pool with .promise()
const ROLE_TABLES = require("../../../config/roleTables");
const Teacher = require("../../models/teacher.model");
const Principal = require("../../models/principal.model");
const Parent = require("../../models/parent.model");
const { recordAuditEvent } = require("../shared/audit/auditLog.service");
const { diagnostic } = require("../../operations/requestDiagnostics");

const PROFILE_MODELS = { teacher: Teacher, principal: Principal, parent: Parent };

async function genderColumnForRole(roleKey) {
  const Model = PROFILE_MODELS[roleKey];
  if (!Model) return "NULL";
  try {
    await Model.ensureGenderColumn();
    return "gender";
  } catch (schemaError) {
    console.warn(`Could not ensure ${roleKey} gender column:`, schemaError.message);
    return "NULL";
  }
}

async function avatarKeyColumnForRole(roleKey) {
  if (roleKey !== "teacher") return "NULL";
  try {
    await Teacher.ensureAvatarKeyColumn();
    return "avatar_key";
  } catch (schemaError) {
    console.warn("Could not ensure teacher avatar_key column:", schemaError.message);
    return "NULL";
  }
}

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = "1h";

exports.login = async (req, res) => {
  try {
    const { userName, password, rememberMe = false } = req.body || {};
    if (typeof userName !== 'string' || !userName || typeof password !== 'string' || !password) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    if (typeof rememberMe !== 'boolean') return res.status(400).json({message:'Remember me must be true or false.'});

    const [rows] = await connection.execute(
      "SELECT * FROM qed_authentication WHERE user_name = ? LIMIT 1",
      [userName],
    );

    if (rows.length === 0) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const user = rows[0];

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const roleKey = String(user.role).toLowerCase();
    const table = ROLE_TABLES[roleKey];
    if (!table) {
      return res
        .status(500)
        .json({ message: "Invalid user role configuration." });
    }

    const genderColumn = await genderColumnForRole(roleKey);
    const avatarKeyColumn = await avatarKeyColumnForRole(roleKey);
    const [profileRows] = await connection.execute(
      `SELECT is_deleted, status, email_address, contact_number, ${genderColumn} AS gender, ${avatarKeyColumn} AS avatar_key, CONCAT_WS(' ', NULLIF(TRIM(first_name), ''), NULLIF(TRIM(middle_name), ''), NULLIF(TRIM(last_name), '')) AS name FROM ${table} WHERE user_id = ? LIMIT 1`,
      [user.id],
    );

    if (profileRows.length === 0) {
      return res.status(403).json({ message: "Invalid credentials" });
    }

    const profile = profileRows[0];

    if (profile.is_deleted === 1) {
      return res.status(403).json({ message: "Invalid credentials" });
    }

    if (profile.status && profile.status.toLowerCase() === "inactive") {
      return res.status(403).json({ message: "Invalid credentials" });
    }

    // ✅ i-log ang successful login para sa Daily Login Frequency analytics
    await connection.execute(
      "INSERT INTO login_logs (user_id, role) VALUES (?, ?)",
      [user.id, user.role],
    );

    try {
      await recordAuditEvent({
        actor: { userId: user.id, userName: user.user_name, fullName: profile.name, role: user.role },
        action: "LOGIN",
        resource: "Authentication",
        method: "POST",
        endpoint: "/api/auth/login",
        statusCode: 200,
        ip: req.ip,
        userAgent: req.get("user-agent"),
      });
    } catch (auditError) {
      console.error("Failed to record successful login:", auditError.message);
    }

    const token = jwt.sign(
      { userId: user.id, userName: user.user_name, role: user.role },
      JWT_SECRET,
      { algorithm: 'HS256', expiresIn: rememberMe ? '7d' : JWT_EXPIRES_IN },
    );

    return res
      .cookie("token", token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
        ...(rememberMe ? { maxAge: 7 * 24 * 60 * 60 * 1000 } : {}),
      })
      .status(200)
      .json({
        message: "Login successful",
        user: {
          id: user.id,
          user_name: user.user_name,
          name: profile.name,
          role: user.role,
          email_address: profile.email_address ?? null,
          contact_number: profile.contact_number ?? null,
          gender: profile.gender ?? null,
          avatar_key: profile.avatar_key ?? null,
          mustChangePassword: !!user.must_change_password,
          token,
        },
      });
  } catch (err) {
    diagnostic("login_failed", err);
    return res.status(500).json({ message: "Server error" });
  }
};

exports.me = async (req, res) => {
  if (!req.user) {
    return res.status(200).json({ user: null });
  }
  try {
    const { userId, userName, role } = req.user;
    const roleKey = String(role).toLowerCase();
    const table = ROLE_TABLES[roleKey];
    const genderColumn = await genderColumnForRole(roleKey);
    const avatarKeyColumn = await avatarKeyColumnForRole(roleKey);

    const [profileRows] = await connection.execute(
      `SELECT CONCAT(first_name, ' ', last_name) AS name, email_address, contact_number, ${genderColumn} AS gender, ${avatarKeyColumn} AS avatar_key FROM ${table} WHERE user_id = ? LIMIT 1`,
      [userId],
    );

    const [authRows] = await connection.execute(
      "SELECT must_change_password FROM qed_authentication WHERE id = ? LIMIT 1",
      [userId],
    );

    const name = profileRows[0]?.name ?? userName;
    const mustChangePassword = !!authRows[0]?.must_change_password;

    res.status(200).json({
      user: {
        id: userId,
        user_name: userName,
        name,
        role,
        email_address: profileRows[0]?.email_address ?? null,
        contact_number: profileRows[0]?.contact_number ?? null,
        gender: profileRows[0]?.gender ?? null,
        avatar_key: profileRows[0]?.avatar_key ?? null,
        mustChangePassword,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
};

const TEACHER_AVATAR_KEYS = new Set([
  "female-braid",
  "male-tie",
  "male-white-shirt",
  "female-pink-hair",
  "male-beard",
  "female-brown-hair",
]);

const PROFILE_UPDATE_COLUMNS = {
  admin: { email: "email_address" },
  principal: { email: "email_address", phone: "contact_number" },
  teacher: { email: "email_address", phone: "contact_number", avatarKey: "avatar_key" },
  parent: { email: "email_address", phone: "contact_number", address: "address" },
};

exports.updateProfile = async (req, res) => {
  try {
    const roleKey = String(req.user?.role ?? "").toLowerCase();
    const table = ROLE_TABLES[roleKey];
    const allowedColumns = PROFILE_UPDATE_COLUMNS[roleKey];
    if (!table || !allowedColumns) {
      return res.status(403).json({ message: "This account cannot edit profile details." });
    }

    const body = req.body ?? {};
    const assignments = [];
    const values = [];
    const profile = {};
    for (const [field, column] of Object.entries(allowedColumns)) {
      if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
      const rawValue = body[field];
      if (field === "avatarKey") {
        if (!TEACHER_AVATAR_KEYS.has(rawValue)) {
          return res.status(400).json({ message: "Choose a valid profile illustration." });
        }
        await Teacher.ensureAvatarKeyColumn();
        profile.avatarKey = rawValue;
        values.push(rawValue);
      } else {
        const value = String(rawValue ?? "").trim();
        if (field === "email" && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
          return res.status(400).json({ message: "Enter a valid email address." });
        }
        profile[field] = value;
        values.push(value || null);
      }
      assignments.push(`${column} = ?`);
    }

    if (assignments.length === 0) {
      return res.status(400).json({ message: "There are no profile changes to save." });
    }

    if (Object.prototype.hasOwnProperty.call(body, "email") && profile.email) {
      for (const candidateTable of Object.values(ROLE_TABLES)) {
        const [duplicates] = await connection.execute(
          `SELECT user_id FROM ${candidateTable} WHERE email_address = ? AND user_id <> ? LIMIT 1`,
          [profile.email, req.user.userId],
        );
        if (duplicates.length) {
          return res.status(409).json({ message: "That email address is already being used by another account." });
        }
      }
    }

    const [existing] = await connection.execute(
      `SELECT user_id FROM ${table} WHERE user_id = ? AND is_deleted = 0 LIMIT 1`,
      [req.user.userId],
    );
    if (!existing.length) return res.status(404).json({ message: "Profile not found." });

    await connection.execute(
      `UPDATE ${table} SET ${assignments.join(", ")} WHERE user_id = ? AND is_deleted = 0`,
      [...values, req.user.userId],
    );

    return res.status(200).json({ profile });
  } catch (error) {
    console.error("updateProfile error:", error);
    return res.status(500).json({ message: "Failed to save profile changes." });
  }
};

exports.changePassword = async (req, res) => {
  try {
    const { userId } = req.user;
    const { newPassword } = req.body;

    if (!newPassword) {
      return res.status(400).json({ message: "New password is required." });
    }

    if (
      newPassword.length < 8 ||
      !/[a-z]/.test(newPassword) ||
      !/[0-9]/.test(newPassword)
    ) {
      return res.status(400).json({
        message:
          "Password must be at least 8 characters, with at least 1 lowercase letter and 1 number.",
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await connection.execute(
      "UPDATE qed_authentication SET password = ?, must_change_password = 0 WHERE id = ?",
      [hashedPassword, userId],
    );

    return res.status(200).json({ message: "Password changed successfully." });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Server error" });
  }
};
// authentication.controller.js

exports.logout = async (req, res) => {
  try {
    res
      .clearCookie("token", {
        secure: process.env.NODE_ENV === "production",
        sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      })
      .status(200)
      .json({ message: "Logout successful" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
};

// Recovery is a separate, single-purpose token boundary.
Object.assign(exports, require("./accountRecovery.controller"));
