var express = require("express");
var router = express.Router();
let { CheckLogin } = require("../utils/authHandler");
let messageModel = require("../schemas/messages");
let userModel = require("../schemas/users");
let mongoose = require("mongoose");
let multer = require("multer");
let path = require("path");

let storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, "uploads/");
  },
  filename: function (req, file, cb) {
    let ext = path.extname(file.originalname);
    let fileName =
      Date.now() + "-" + Math.round(Math.random() * 1000_000_000) + ext;
    cb(null, fileName);
  },
});
let upload = multer({
  storage: storage,
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
});

router.get("/:userID", CheckLogin, async function (req, res, next) {
  try {
    let currentUserId = req.user._id;
    let targetUserId = req.params.userID;

    if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
      res.status(400).send({
        message: "userID khong hop le",
      });
      return;
    }

    let targetUser = await userModel.findById(targetUserId);
    if (!targetUser) {
      res.status(404).send({
        message: "khong tim thay user nhan tin",
      });
      return;
    }

    let messages = await messageModel
      .find({
        $or: [
          {
            from: currentUserId,
            to: targetUserId,
          },
          {
            from: targetUserId,
            to: currentUserId,
          },
        ],
      })
      .sort({ createdAt: 1 });

    res.send(messages);
  } catch (error) {
    res.status(400).send({ message: error.message });
  }
});

router.post(
  "/:userID",
  CheckLogin,
  upload.single("file"),
  async function (req, res, next) {
    try {
      let currentUserId = req.user._id;
      let targetUserId = req.params.userID;

      if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
        res.status(400).send({
          message: "userID khong hop le",
        });
        return;
      }

      let targetUser = await userModel.findById(targetUserId);
      if (!targetUser) {
        res.status(404).send({
          message: "khong tim thay user nhan tin",
        });
        return;
      }

      let messageContent = null;
      if (req.file) {
        messageContent = {
          type: "file",
          text: req.file.path,
        };
      } else {
        let text = (req.body.text || "").trim();
        if (!text) {
          res.status(400).send({
            message: "text khong duoc de trong khi gui tin nhan text",
          });
          return;
        }
        messageContent = {
          type: "text",
          text: text,
        };
      }

      let newMessage = new messageModel({
        from: currentUserId,
        to: targetUserId,
        messageContent: messageContent,
      });
      await newMessage.save();

      res.status(201).send(newMessage);
    } catch (error) {
      res.status(400).send({ message: error.message });
    }
  },
);

router.get("/", CheckLogin, async function (req, res, next) {
  try {
    let currentUserId = req.user._id;

    let result = await messageModel.aggregate([
      {
        $match: {
          $or: [
            { from: new mongoose.Types.ObjectId(currentUserId) },
            { to: new mongoose.Types.ObjectId(currentUserId) },
          ],
        },
      },
      {
        $addFields: {
          chatUser: {
            $cond: [
              { $eq: ["$from", new mongoose.Types.ObjectId(currentUserId)] },
              "$to",
              "$from",
            ],
          },
        },
      },
      {
        $sort: { createdAt: -1 },
      },
      {
        $group: {
          _id: "$chatUser",
          lastMessage: { $first: "$$ROOT" },
        },
      },
      {
        $lookup: {
          from: "users",
          localField: "_id",
          foreignField: "_id",
          as: "user",
        },
      },
      {
        $unwind: {
          path: "$user",
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $sort: {
          "lastMessage.createdAt": -1,
        },
      },
    ]);

    res.send(result);
  } catch (error) {
    res.status(400).send({ message: error.message });
  }
});

module.exports = router;
