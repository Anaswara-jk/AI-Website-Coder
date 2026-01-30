import prisma from '../lib/prisma';

async function fixCredits() {
  const result = await prisma.user.updateMany({
    where: { credits: 0 }, // only update users with 0 credits
    data: { credits: 20 },
  });

  console.log(`Updated ${result.count} users with 20 credits`);
  process.exit(0);
}

fixCredits().catch(err => {
  console.error(err);
  process.exit(1);
});
