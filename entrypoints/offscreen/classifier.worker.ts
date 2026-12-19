/// <reference lib="webworker" />
import { classifyWithModel, trainClassifier } from "../../modules/classifier/naiveBayes";
import type { ClassifierWorkerRequest, ClassifierWorkerResponse } from "../../modules/classifier/workerProtocol";
import type { ClassifierModel } from "../../modules/types";

let cached: { key: string; model: ClassifierModel } | undefined;

self.addEventListener("message", (event: MessageEvent<ClassifierWorkerRequest>) => {
  const { id, task } = event.data;
  try {
    let result: ClassifierWorkerResponse["result"];
    switch (task.type) {
      case "bootstrap":
        result = trainClassifier([], 1, task.categories);
        break;
      case "train":
        result = trainClassifier(task.examples, task.version, task.categories, task.retiredCategoryIds);
        break;
      case "classify-batch": {
        if (task.model) cached = { key: task.modelKey, model: task.model };
        if (cached?.key !== task.modelKey) {
          self.postMessage({ id, success: false, error: "MODEL_MISSING" });
          return;
        }
        const { model } = cached;
        result = task.articles.map((article) => classifyWithModel(article, model));
        break;
      }
    }
    const response: ClassifierWorkerResponse = { id, success: true, result };
    self.postMessage(response);
  } catch (error) {
    const response: ClassifierWorkerResponse = { id, success: false, error: String(error) };
    self.postMessage(response);
  }
});
