"use strict";
const config = require("./src/config");
const { createApp } = require("./src/app");

createApp().listen(config.PORT, () => {
  console.log(`Airwise running on port ${config.PORT}`);
});
