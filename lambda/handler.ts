/** Placeholder handler: exercises the cross-stack import and local esbuild bundling. */
export const handler = async (): Promise<{ statusCode: number }> => {
  console.log(`TOPIC_ARN=${process.env.TOPIC_ARN}`);
  return { statusCode: 200 };
};
